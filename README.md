# HLH LICENSE PRO — Cloudflare Edition

Cloudflare-native starter:
- Cloudflare Workers: API and static admin site
- Cloudflare D1: license database
- Workers secrets: admin password and signing secret
- MQL5 client: validates MT5 login + exact broker server

## 1. Create D1 database
```bash
npx wrangler d1 create hlh-license-db
```
Copy the returned database_id into `wrangler.toml`.

## 2. Apply schema
```bash
npx wrangler d1 execute hlh-license-db --remote --file=./migrations/0001_schema.sql
```

## 3. Set secrets
Use a strong unique admin password and a random signing secret (at least 32 random bytes):
```bash
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put JWT_SECRET
```
Do not put either secret in source code, dashboard JavaScript, or the MQL5 EA.

## 4. Deploy
Install Wrangler and deploy:
```bash
npm install
npx wrangler deploy
```
Your API URL will be:
`https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/api/validate`

Your admin page will be at:
`https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/`

## 5. MT5 setup
In MT5:
Tools -> Options -> Expert Advisors -> Allow WebRequest for listed URL.
Add the Worker origin, e.g. `https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev`.

Copy `mql5/HLH_License.mqh` to `MQL5/Include/`.
Set `HLH_API_URL` to the full `/api/validate` endpoint.

Integrate with your EA's EXISTING event handlers:
```cpp
// Existing OnInit()
if(!HLH_License_Init()) return INIT_FAILED;

// Existing OnTimer()
HLH_License_Timer();

// Existing OnDeinit()
HLH_License_Deinit();
```
Before every NEW order / new position / scale-in:
```cpp
if(!HLH_License_CanTrade()) return;
```
Do not block management or closing of existing positions when license validation fails.

## Admin use
1. Open the deployed Worker URL.
2. Sign in with the ADMIN_PASSWORD secret.
3. Create Monthly (30 days) or Lifetime keys.
4. Copy the activation key immediately. Only its SHA-256 hash is stored.
5. The first successful validation binds it to the MT5 login and exact broker-server string.

## API
POST `/api/validate` (public):
```json
{"license_key":"HLH-...","product_code":"HLH-AUTO-MT5","mt5_login":"123456","broker_server":"Broker-Server"}
```
Success:
```json
{"valid":true,"status":"active","message":"License verified"}
```

Admin endpoints require `Authorization: Bearer <token>`:
- POST `/api/admin/login` `{ "password": "..." }`
- GET `/api/admin/licenses`
- POST `/api/admin/licenses` `{ "plan":"monthly|lifetime","customer_label":"...","notes":"..." }`
- POST `/api/admin/action` `{ "id":"...","action":"suspend|activate|revoke|extend","days":30 }`

## Important limitations / production hardening
This is a deployable starter, not unremovable DRM. An EA owner can patch client-side checks. For commercial release, add rate limiting (Cloudflare WAF/rate limiting rules), monitoring, key rotation, backup/export procedures, and signed validation responses if desired. Protect the admin route with Cloudflare Access or additional MFA for stronger security. Keep the admin password and JWT secret private.
