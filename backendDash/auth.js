// Admin accounts, sign-in and sessions.
//
// - Accounts live in the "Users" tab of the Google Sheet (passwords are
//   scrypt hashes, never stored in clear).
// - A session is a signed token kept by the browser until "Sign out": it
//   survives server restarts (Render free plan sleeps). "Sign out
//   everywhere" and removing an account invalidate every token at once.
// - First run: /admin creates the first admin, either with the setup code
//   (ADMIN_SETUP_CODE) or, when e-mail is set up, for an address listed in
//   ADMIN_EMAILS after confirming it by e-mail. That admin invites others.
// - Sign-in is rate limited per address and per IP.
const crypto = require("crypto");
const express = require("express");
const store = require("./store");
const { mailConfigured, sendTemplate } = require("./mailer");
const { addHistory } = require("./history");

const TAB = "Users";
const HEADERS = [
  "id", "email", "name", "role", "status", "passwordHash", "emailVerified", "sessionVersion",
  "createdAt", "invitedBy", "lastLoginAt", "lastLoginIp", "appUrl", "tokenType", "tokenHash", "tokenExpires", "inviteMailed",
];
const MIN_PASSWORD = 10;

// ── Passwords ──────────────────────────────────────────
const SCRYPT = { N: 16384, r: 8, p: 1 };
function hashPassword(password) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16);
    crypto.scrypt(password, salt, 64, SCRYPT, (err, key) => {
      if (err) return reject(err);
      resolve(`scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${key.toString("base64")}`);
    });
  });
}
function verifyPassword(password, stored) {
  return new Promise((resolve) => {
    const parts = String(stored || "").split("$");
    if (parts.length !== 6 || parts[0] !== "scrypt") {
      // compare against a dummy hash so a missing account takes as long as a wrong password
      crypto.scrypt(String(password), "dummy-salt-dummy", 64, SCRYPT, () => resolve(false));
      return;
    }
    const [, N, r, p, salt, hash] = parts;
    const expected = Buffer.from(hash, "base64");
    crypto.scrypt(String(password), Buffer.from(salt, "base64"), expected.length, { N: +N, r: +r, p: +p }, (err, key) => {
      resolve(!err && crypto.timingSafeEqual(key, expected));
    });
  });
}
function passwordProblem(pw) {
  if (typeof pw !== "string" || pw.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (pw.length > 200) return "That password is too long.";
  if (/^(.)\1+$/.test(pw)) return "Choose a less predictable password.";
  return null;
}

// ── Session tokens ─────────────────────────────────────
const SECRET = process.env.ADMIN_SECRET
  || (process.env.GOOGLE_PRIVATE_KEY
    ? crypto.createHash("sha256").update(`dashboard-admin|${process.env.GOOGLE_PRIVATE_KEY}`).digest("hex")
    : crypto.randomBytes(32).toString("hex"));
const b64 = (s) => Buffer.from(s).toString("base64url");
const sign = (data) => crypto.createHmac("sha256", SECRET).update(data).digest("base64url");

function makeSession(user) {
  const body = b64(JSON.stringify({ u: user.id, v: Number(user.sessionVersion) || 1, t: Date.now() }));
  return `${body}.${sign(body)}`;
}
function readSession(token) {
  const [body, mac] = String(token || "").split(".");
  if (!body || !mac) return null;
  const good = sign(body);
  if (mac.length !== good.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(good))) return null;
  try { return JSON.parse(Buffer.from(body, "base64url").toString()); } catch { return null; }
}

// one-time tokens (invite / verify / reset): only their hash is stored
const newToken = () => crypto.randomBytes(32).toString("base64url");
const tokenHash = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
const TOKEN_TTL = { invite: 7 * 86400e3, verify: 2 * 86400e3, reset: 3600e3 };

// ── Users (cached, the sheet is the source of truth) ───
let cache = { users: null, at: 0 };
async function loadUsers(force = false) {
  if (!force && cache.users && Date.now() - cache.at < 30e3) return cache.users;
  const rows = await store.readTab(TAB, HEADERS);
  cache = { users: rows.filter((u) => u.id && u.status !== "removed"), at: Date.now() };
  return cache.users;
}
const normEmail = (e) => String(e || "").trim().toLowerCase();
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 200;
const findByEmail = async (email) => (await loadUsers()).find((u) => normEmail(u.email) === normEmail(email));
const findById = async (id, force) => (await loadUsers(force)).find((u) => u.id === id);

async function saveUser(user) {
  if (user._row) await store.updateRow(TAB, HEADERS, user._row, user);
  else await store.appendRows(TAB, HEADERS, [user]);
  await loadUsers(true);
  return findById(user.id);
}

const publicUser = (u) => ({
  id: u.id, email: u.email, name: u.name, role: u.role || "admin", status: u.status,
  emailVerified: u.emailVerified === "true", createdAt: u.createdAt, invitedBy: u.invitedBy,
  lastLoginAt: u.lastLoginAt || null,
});

// ── Rate limiting (in memory) ──────────────────────────
const attempts = new Map(); // key -> [timestamps]
const WINDOW = 15 * 60e3;
function tooMany(key, max) {
  const now = Date.now();
  const list = (attempts.get(key) || []).filter((t) => now - t < WINDOW);
  attempts.set(key, list);
  return list.length >= max;
}
const fail = (key) => attempts.set(key, [...(attempts.get(key) || []), Date.now()]);
setInterval(() => { const now = Date.now(); for (const [k, l] of attempts) if (!l.some((t) => now - t < WINDOW)) attempts.delete(k); }, 10 * 60e3).unref();

// ── Links in e-mails ───────────────────────────────────
// Never taken from a request header an attacker controls: PUBLIC_URL, or the
// address an admin really signed in from.
function cleanOrigin(o) {
  try { const u = new URL(o); return /^https?:$/.test(u.protocol) ? u.origin : null; } catch { return null; }
}
async function appUrlFor(user) {
  if (process.env.PUBLIC_URL) return cleanOrigin(process.env.PUBLIC_URL);
  if (user?.appUrl) return user.appUrl;
  const any = (await loadUsers()).find((u) => u.appUrl);
  return any?.appUrl || null;
}
const adminLink = (base, kind, token) => `${base}/admin/?${kind}=${encodeURIComponent(token)}`;

// ── Middleware ─────────────────────────────────────────
async function requireAdmin(req, res, next) {
  try {
    const token = (req.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const s = readSession(token);
    if (!s) return res.status(401).json({ error: "Please sign in." });
    let user = await findById(s.u);
    if (!user || String(Number(user.sessionVersion) || 1) !== String(s.v)) user = await findById(s.u, true);
    if (!user || user.status !== "active" || String(Number(user.sessionVersion) || 1) !== String(s.v)) {
      return res.status(401).json({ error: "Your session has ended. Please sign in again." });
    }
    req.admin = user;
    next();
  } catch (err) {
    res.status(503).json({ error: store.explain(err) });
  }
}

const wrap = (fn) => (req, res) => fn(req, res).catch((err) => {
  console.error("admin error:", err.message);
  res.status(err.status || 500).json({ error: err.status ? err.message : store.explain(err) });
});
const httpError = (status, message) => Object.assign(new Error(message), { status });

// ── Routes ─────────────────────────────────────────────
const router = express.Router();

router.get("/status", wrap(async (req, res) => {
  const sheet = await store.writeStatus();
  let setupNeeded = false;
  if (sheet.ok) setupNeeded = !(await loadUsers()).some((u) => u.status === "active");
  res.json({
    sheet: { writable: sheet.ok, message: sheet.message, serviceAccount: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || null },
    setupNeeded,
    mail: mailConfigured(),
    setupCode: Boolean(process.env.ADMIN_SETUP_CODE),
    adminEmails: Boolean(process.env.ADMIN_EMAILS),
    passwordMin: MIN_PASSWORD,
  });
}));

router.post("/setup", wrap(async (req, res) => {
  const ip = req.ip;
  if (tooMany(`setup|${ip}`, 10)) throw httpError(429, "Too many attempts. Try again in 15 minutes.");
  const users = await loadUsers(true);
  if (users.some((u) => u.status === "active")) throw httpError(409, "The first admin already exists. Sign in instead.");

  const email = normEmail(req.body.email);
  const name = String(req.body.name || "").trim().slice(0, 80);
  const { password, code } = req.body;
  if (!validEmail(email)) throw httpError(400, "Enter a valid e-mail address.");
  const problem = passwordProblem(password);
  if (problem) throw httpError(400, problem);

  const setupCode = process.env.ADMIN_SETUP_CODE;
  const allowed = String(process.env.ADMIN_EMAILS || "").split(/[,;\s]+/).map(normEmail).filter(Boolean);
  const codeOk = setupCode && typeof code === "string" && code.length === setupCode.length
    && crypto.timingSafeEqual(Buffer.from(code), Buffer.from(setupCode));
  const viaEmail = !codeOk && mailConfigured() && allowed.includes(email);
  if (!codeOk && !viaEmail) {
    fail(`setup|${ip}`);
    if (setupCode && code) throw httpError(403, "That setup code is not right.");
    if (!setupCode && !mailConfigured()) {
      throw httpError(403, "Setup is locked. Add ADMIN_SETUP_CODE (or BREVO_API_KEY, MAIL_FROM and ADMIN_EMAILS) to the server settings on Render, then try again.");
    }
    throw httpError(403, setupCode
      ? "Enter the setup code from the server settings (ADMIN_SETUP_CODE)."
      : "This e-mail address is not in ADMIN_EMAILS on the server.");
  }

  const origin = cleanOrigin(req.get("origin"));
  const user = {
    id: crypto.randomBytes(8).toString("hex"), email, name: name || email.split("@")[0], role: "admin",
    status: codeOk ? "active" : "pending", passwordHash: await hashPassword(password),
    emailVerified: "false", sessionVersion: "1", createdAt: new Date().toISOString(), invitedBy: "",
    appUrl: codeOk ? origin || "" : "",
    lastLoginAt: codeOk ? new Date().toISOString() : "",
  };
  // remove an earlier unfinished attempt for the same address
  const stale = users.find((u) => normEmail(u.email) === email && u.status === "pending");
  if (stale) Object.assign(user, { _row: stale._row, id: stale.id });

  let mailSent = false;
  if (mailConfigured()) {
    const t = newToken();
    Object.assign(user, { tokenType: "verify", tokenHash: tokenHash(t), tokenExpires: String(Date.now() + TOKEN_TTL.verify) });
    const base = cleanOrigin(process.env.PUBLIC_URL) || origin;
    if (base) {
      try { await sendTemplate("verify", email, { url: adminLink(base, "verify", t) }); mailSent = true; } catch (err) { console.error(err.message); }
    }
  }
  const saved = await saveUser(user);
  await addHistory({ by: email, action: "admin created", note: codeOk ? "first admin (setup code)" : "first admin (e-mail confirmation)" }).catch(() => {});
  if (codeOk) {
    return res.json({ ok: true, token: makeSession(saved), user: publicUser(saved), verificationSent: mailSent });
  }
  if (!mailSent) throw httpError(502, "The confirmation e-mail could not be sent. Check BREVO_API_KEY and MAIL_FROM, or use ADMIN_SETUP_CODE.");
  res.json({ ok: true, pending: true, message: `We sent a confirmation link to ${email}. Open it to activate the account.` });
}));

router.post("/login", wrap(async (req, res) => {
  const email = normEmail(req.body.email);
  const ip = req.ip;
  if (tooMany(`login|${email}`, 5) || tooMany(`login-ip|${ip}`, 30)) {
    throw httpError(429, "Too many sign-in attempts. Wait 15 minutes, or reset your password.");
  }
  const user = await findByEmail(email);
  const ok = await verifyPassword(String(req.body.password || ""), user?.passwordHash);
  if (!user || !ok) {
    fail(`login|${email}`); fail(`login-ip|${ip}`);
    throw httpError(401, "Wrong e-mail or password.");
  }
  if (user.status === "pending") throw httpError(403, "Confirm your e-mail first: open the link we sent you.");
  if (user.status !== "active") throw httpError(403, "This account is not active.");
  attempts.delete(`login|${email}`);
  const origin = cleanOrigin(req.get("origin"));
  const saved = await saveUser({ ...user, lastLoginAt: new Date().toISOString(), lastLoginIp: ip, appUrl: origin || user.appUrl });
  res.json({ token: makeSession(saved), user: publicUser(saved) });
}));

router.get("/me", requireAdmin, wrap(async (req, res) => {
  res.json({ user: publicUser(req.admin), mail: mailConfigured() });
}));

router.post("/logout-all", requireAdmin, wrap(async (req, res) => {
  const saved = await saveUser({ ...req.admin, sessionVersion: String((Number(req.admin.sessionVersion) || 1) + 1) });
  res.json({ ok: true, token: makeSession(saved) }); // this device stays signed in
}));

router.post("/password", requireAdmin, wrap(async (req, res) => {
  if (!(await verifyPassword(String(req.body.current || ""), req.admin.passwordHash))) throw httpError(400, "Your current password is not right.");
  const problem = passwordProblem(req.body.password);
  if (problem) throw httpError(400, problem);
  const saved = await saveUser({
    ...req.admin, passwordHash: await hashPassword(req.body.password),
    sessionVersion: String((Number(req.admin.sessionVersion) || 1) + 1),
  });
  res.json({ ok: true, token: makeSession(saved) });
}));

router.post("/forgot", wrap(async (req, res) => {
  const email = normEmail(req.body.email);
  const ip = req.ip;
  const answer = { ok: true, mail: mailConfigured(), message: mailConfigured()
    ? "If this address has an admin account, a reset link is on its way."
    : "E-mail is not set up on this server. Ask another admin to create a reset link for you (Admin → Admins → Reset password)." };
  if (tooMany(`forgot|${ip}`, 5) || !mailConfigured()) return res.json(answer);
  fail(`forgot|${ip}`);
  const user = await findByEmail(email);
  if (user && user.status === "active") {
    const base = await appUrlFor(user);
    if (base) {
      const t = newToken();
      await saveUser({ ...user, tokenType: "reset", tokenHash: tokenHash(t), tokenExpires: String(Date.now() + TOKEN_TTL.reset) });
      sendTemplate("reset", user.email, { url: adminLink(base, "reset", t) }).catch((err) => console.error(err.message));
    }
  }
  res.json(answer);
}));

async function byToken(type, token) {
  if (!token) return null;
  const h = tokenHash(token);
  const user = (await loadUsers(true)).find((u) => u.tokenType === type && u.tokenHash === h);
  if (!user || Number(user.tokenExpires) < Date.now()) return null;
  return user;
}
const clearToken = { tokenType: "", tokenHash: "", tokenExpires: "" };

router.get("/token-info", wrap(async (req, res) => {
  const { type, token } = req.query;
  if (!["invite", "reset", "verify"].includes(type)) throw httpError(400, "Unknown link.");
  const user = await byToken(type, token);
  if (!user) throw httpError(410, "This link has expired or was already used. Ask for a new one.");
  res.json({ email: user.email, name: user.name });
}));

router.post("/reset", wrap(async (req, res) => {
  if (tooMany(`token|${req.ip}`, 20)) throw httpError(429, "Too many attempts. Try again later.");
  const user = await byToken("reset", req.body.token);
  if (!user) { fail(`token|${req.ip}`); throw httpError(410, "This reset link has expired or was already used."); }
  const problem = passwordProblem(req.body.password);
  if (problem) throw httpError(400, problem);
  const saved = await saveUser({
    ...user, ...clearToken, passwordHash: await hashPassword(req.body.password),
    emailVerified: "true", // the link came by e-mail
    sessionVersion: String((Number(user.sessionVersion) || 1) + 1),
    lastLoginAt: new Date().toISOString(),
  });
  await addHistory({ by: saved.email, action: "password reset" }).catch(() => {});
  res.json({ token: makeSession(saved), user: publicUser(saved) });
}));

router.post("/verify", wrap(async (req, res) => {
  if (tooMany(`token|${req.ip}`, 20)) throw httpError(429, "Too many attempts. Try again later.");
  const user = await byToken("verify", req.body.token);
  if (!user) { fail(`token|${req.ip}`); throw httpError(410, "This confirmation link has expired or was already used."); }
  const wasPending = user.status === "pending";
  if (wasPending && (await loadUsers()).some((u) => u.status === "active")) {
    throw httpError(409, "An admin already exists. Ask them to invite you.");
  }
  const origin = cleanOrigin(req.get("origin"));
  const saved = await saveUser({ ...user, ...clearToken, emailVerified: "true", status: "active", appUrl: user.appUrl || origin || "" });
  res.json({ token: makeSession(saved), user: publicUser(saved), message: "E-mail confirmed." });
}));

router.post("/accept", wrap(async (req, res) => {
  if (tooMany(`token|${req.ip}`, 20)) throw httpError(429, "Too many attempts. Try again later.");
  const user = await byToken("invite", req.body.token);
  if (!user) { fail(`token|${req.ip}`); throw httpError(410, "This invitation has expired or was already used. Ask for a new one."); }
  const problem = passwordProblem(req.body.password);
  if (problem) throw httpError(400, problem);
  const origin = cleanOrigin(req.get("origin"));
  const saved = await saveUser({
    ...user, ...clearToken, status: "active", name: String(req.body.name || user.name).trim().slice(0, 80) || user.name,
    passwordHash: await hashPassword(req.body.password),
    emailVerified: user.inviteMailed === "true" || user.emailVerified === "true" ? "true" : "false",
    lastLoginAt: new Date().toISOString(), appUrl: origin || user.appUrl || "",
  });
  await addHistory({ by: saved.email, action: "invitation accepted" }).catch(() => {});
  res.json({ token: makeSession(saved), user: publicUser(saved) });
}));

// ── Admins list (Users page) ───────────────────────────
router.get("/users", requireAdmin, wrap(async (req, res) => {
  const users = await loadUsers(true);
  res.json({ users: users.map(publicUser), mail: mailConfigured(), me: req.admin.id });
}));

router.post("/users/invite", requireAdmin, wrap(async (req, res) => {
  const email = normEmail(req.body.email);
  const name = String(req.body.name || "").trim().slice(0, 80);
  if (!validEmail(email)) throw httpError(400, "Enter a valid e-mail address.");
  const existing = await findByEmail(email);
  if (existing && existing.status === "active") throw httpError(409, "This person is already an admin.");
  const t = newToken();
  const base = (await appUrlFor(req.admin)) || cleanOrigin(req.get("origin"));
  const link = adminLink(base, "invite", t);
  const user = {
    ...(existing || {}),
    id: existing?.id || crypto.randomBytes(8).toString("hex"), email, name: name || existing?.name || email.split("@")[0],
    role: "admin", status: "invited", passwordHash: "", emailVerified: "false", sessionVersion: existing?.sessionVersion || "1",
    createdAt: existing?.createdAt || new Date().toISOString(), invitedBy: req.admin.email,
    tokenType: "invite", tokenHash: tokenHash(t), tokenExpires: String(Date.now() + TOKEN_TTL.invite),
  };
  let mailed = false;
  let mailError = null;
  if (mailConfigured()) {
    try { await sendTemplate("invite", email, { url: link, inviter: req.admin.name || req.admin.email }); mailed = true; } catch (err) { mailError = err.message; }
  }
  await saveUser({ ...user, inviteMailed: mailed ? "true" : "false" });
  await addHistory({ by: req.admin.email, action: "admin invited", note: email }).catch(() => {});
  // without e-mail the inviting admin passes the link on (WhatsApp, Teams…)
  res.json({ ok: true, mailed, mailError, link: mailed ? null : link });
}));

router.post("/users/:id/reset-link", requireAdmin, wrap(async (req, res) => {
  const user = await findById(req.params.id, true);
  if (!user || user.status !== "active") throw httpError(404, "Admin not found.");
  const t = newToken();
  const base = (await appUrlFor(req.admin)) || cleanOrigin(req.get("origin"));
  const link = adminLink(base, "reset", t);
  await saveUser({ ...user, tokenType: "reset", tokenHash: tokenHash(t), tokenExpires: String(Date.now() + 24 * 3600e3) });
  let mailed = false;
  if (mailConfigured() && req.body?.send !== false) {
    try { await sendTemplate("reset", user.email, { url: link }); mailed = true; } catch (err) { console.error(err.message); }
  }
  await addHistory({ by: req.admin.email, action: "password reset link created", note: user.email }).catch(() => {});
  res.json({ ok: true, mailed, link: mailed ? null : link });
}));

router.delete("/users/:id", requireAdmin, wrap(async (req, res) => {
  const user = await findById(req.params.id, true);
  if (!user) throw httpError(404, "Admin not found.");
  if (user.id === req.admin.id) throw httpError(400, "You cannot remove your own account.");
  const actives = (await loadUsers()).filter((u) => u.status === "active");
  if (user.status === "active" && actives.length <= 1) throw httpError(400, "At least one admin must remain.");
  await saveUser({ ...user, ...clearToken, status: "removed", passwordHash: "", sessionVersion: String((Number(user.sessionVersion) || 1) + 1) });
  await addHistory({ by: req.admin.email, action: "admin removed", note: user.email }).catch(() => {});
  res.json({ ok: true });
}));

module.exports = { router, requireAdmin, wrap, httpError, hashPassword, verifyPassword, USERS_HEADERS: HEADERS };
