const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,Authorization",
  "Content-Type": "application/json; charset=utf-8"
};

function response(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: corsHeaders });
}
function nowIso() { return new Date().toISOString(); }
function b64url(bytes) {
  let binary = "";
  for (const b of new Uint8Array(bytes)) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function fromB64url(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return Uint8Array.from(atob(s), c => c.charCodeAt(0));
}
async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("");
}
async function signToken(payload, secret) {
  const head = b64url(new TextEncoder().encode(JSON.stringify({alg:"HS256",typ:"JWT"})));
  const body = b64url(new TextEncoder().encode(JSON.stringify(payload)));
  const data = `${head}.${body}`;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    {name:"HMAC",hash:"SHA-256"}, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return `${data}.${b64url(sig)}`;
}
async function verifyToken(token, secret) {
  try {
    const [h,p,s] = token.split(".");
    if (!h || !p || !s) return false;
    const data = `${h}.${p}`;
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
      {name:"HMAC",hash:"SHA-256"}, false, ["verify"]);
    const ok = await crypto.subtle.verify("HMAC", key, fromB64url(s), new TextEncoder().encode(data));
    if (!ok) return false;
    const payload = JSON.parse(new TextDecoder().decode(fromB64url(p)));
    return payload.role === "admin" && payload.exp > Math.floor(Date.now()/1000);
  } catch { return false; }
}
function newKey() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  let chunks = [];
  for (let i=0;i<20;i+=5) {
    let s="";
    for(let j=i;j<i+5;j++) s += alphabet[bytes[j] % alphabet.length];
    chunks.push(s);
  }
  return "HLH-" + chunks.join("-");
}
function safeEqual(a,b) {
  const aa = new TextEncoder().encode(a), bb = new TextEncoder().encode(b);
  if (aa.length !== bb.length) return false;
  let diff = 0; for(let i=0;i<aa.length;i++) diff |= aa[i] ^ bb[i];
  return diff === 0;
}
async function adminAuth(req, env) {
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return false;
  return await verifyToken(auth.slice(7), env.JWT_SECRET);
}
async function readJson(req) {
  try { return await req.json(); } catch { return null; }
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, {headers:corsHeaders});
    const url = new URL(req.url);
    if (url.pathname === "/api/health" && req.method === "GET") {
      return response({ok:true,service:"HLH LICENSE PRO",time:nowIso()});
    }

    if (url.pathname === "/api/validate" && req.method === "POST") {
      const body = await readJson(req);
      if (!body) return response({valid:false,status:"invalid",message:"Invalid JSON"},400);
      const key = String(body.license_key || "").trim().toUpperCase();
      const product = String(body.product_code || "");
      const login = String(body.mt5_login || "");
      const broker = String(body.broker_server || "");
      if (key.length < 10 || !login || !broker || product !== "HLH-AUTO-MT5")
        return response({valid:false,status:"invalid",message:"Invalid activation details"},400);

      const hash = await sha256(key);
      let lic = await env.DB.prepare("SELECT * FROM licenses WHERE license_hash = ?")
        .bind(hash).first();
      if (!lic) return response({valid:false,status:"invalid",message:"License not found"});
      if (lic.product_code !== product) return response({valid:false,status:"invalid",message:"Wrong product"});
      if (lic.status !== "active") return response({valid:false,status:lic.status,message:"License is not active"});
      if (lic.expires_at && Date.parse(lic.expires_at) <= Date.now())
        return response({valid:false,status:"expired",message:"License expired"});

      if (!lic.bound_login && !lic.bound_broker_server) {
        await env.DB.prepare(
          "UPDATE licenses SET bound_login=?, bound_broker_server=? WHERE id=? AND bound_login IS NULL AND bound_broker_server IS NULL"
        ).bind(login,broker,lic.id).run();
        lic = await env.DB.prepare("SELECT * FROM licenses WHERE id=?").bind(lic.id).first();
      }
      if (lic.bound_login !== login || lic.bound_broker_server !== broker)
        return response({valid:false,status:"binding_mismatch",message:"License belongs to another MT5 account or broker server"});
      await env.DB.prepare("UPDATE licenses SET last_validated_at=? WHERE id=?")
        .bind(nowIso(),lic.id).run();
      return response({valid:true,status:"active",message:"License verified"});
    }

    if (url.pathname === "/api/admin/login" && req.method === "POST") {
      const body = await readJson(req);
      const password = String(body?.password || "");
      if (!env.ADMIN_PASSWORD || !env.JWT_SECRET || !safeEqual(password,env.ADMIN_PASSWORD))
        return response({error:"Invalid administrator password"},401);
      const token = await signToken({role:"admin",exp:Math.floor(Date.now()/1000)+8*60*60},env.JWT_SECRET);
      return response({token,expires_in:28800});
    }

    if (url.pathname.startsWith("/api/admin/")) {
      if (!(await adminAuth(req,env))) return response({error:"Unauthorized"},401);

      if (url.pathname === "/api/admin/licenses" && req.method === "GET") {
        const {results=[]} = await env.DB.prepare(
          "SELECT id,product_code,plan,status,customer_label,bound_login,bound_broker_server,expires_at,created_at,last_validated_at,notes FROM licenses ORDER BY created_at DESC LIMIT 300"
        ).all();
        return response({licenses:results});
      }

      if (url.pathname === "/api/admin/licenses" && req.method === "POST") {
        const body = await readJson(req);
        const plan = body?.plan;
        if (!["monthly","lifetime"].includes(plan)) return response({error:"Plan must be monthly or lifetime"},400);
        const key = newKey(), id = crypto.randomUUID();
        const expiry = plan === "monthly" ? new Date(Date.now()+30*86400000).toISOString() : null;
        await env.DB.prepare(
          "INSERT INTO licenses (id,license_hash,product_code,plan,status,customer_label,expires_at,notes,created_at) VALUES (?,?,?,?,?,?,?,?,?)"
        ).bind(id,await sha256(key),"HLH-AUTO-MT5",plan,"active",
          String(body.customer_label||"").slice(0,120)||null,expiry,
          String(body.notes||"").slice(0,1000)||null,nowIso()).run();
        await env.DB.prepare("INSERT INTO audit_log (license_id,action,details,created_at) VALUES (?,?,?,?)")
          .bind(id,"create",JSON.stringify({plan}),nowIso()).run();
        return response({license:{id,plan,status:"active",customer_label:body.customer_label||null,expires_at:expiry},activation_key:key});
      }

      if (url.pathname === "/api/admin/action" && req.method === "POST") {
        const body = await readJson(req);
        const id = String(body?.id||"");
        const action = String(body?.action||"");
        const lic = await env.DB.prepare("SELECT * FROM licenses WHERE id=?").bind(id).first();
        if (!lic) return response({error:"License not found"},404);
        if (["suspend","activate","revoke"].includes(action)) {
          const status = action === "suspend" ? "suspended" : action === "revoke" ? "revoked" : "active";
          await env.DB.prepare("UPDATE licenses SET status=? WHERE id=?").bind(status,id).run();
          await env.DB.prepare("INSERT INTO audit_log (license_id,action,created_at) VALUES (?,?,?)")
            .bind(id,action,nowIso()).run();
          return response({id,status});
        }
        if (action === "extend") {
          if (lic.plan !== "monthly") return response({error:"Only monthly licenses can be extended"},400);
          const days = Math.max(1,Math.min(3650,Number(body.days||30)));
          const base = lic.expires_at && Date.parse(lic.expires_at)>Date.now()?Date.parse(lic.expires_at):Date.now();
          const expiry = new Date(base+days*86400000).toISOString();
          await env.DB.prepare("UPDATE licenses SET expires_at=?,status='active' WHERE id=?").bind(expiry,id).run();
          await env.DB.prepare("INSERT INTO audit_log (license_id,action,details,created_at) VALUES (?,?,?,?)")
            .bind(id,"extend",JSON.stringify({days}),nowIso()).run();
          return response({id,status:"active",expires_at:expiry});
        }
        return response({error:"Unknown action"},400);
      }
      return response({error:"Not found"},404);
    }

    return env.ASSETS.fetch(req);
  }
};
