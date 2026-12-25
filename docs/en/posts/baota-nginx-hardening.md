---
title: "Baota + Nginx Hardening: Four Traps from a Blog Config Audit"
date: 2026-12-25
tags: [Server Ops, Security]
description: "A Baota panel that would not open led to a full security pass over my blog's Nginx config — an HSTS misdiagnosis, duplicate server blocks, add_header inheritance, and duplicate SSL directives from Baota. Plus a verification checklist and a 90-day manual certificate renewal routine."
tldr: "The panel was never broken. Along the way I hardened the blog's Nginx config and hit four traps: HSTS misdiagnosis, duplicate server blocks, add_header inheritance, and duplicate Baota SSL directives."
---

# Baota + Nginx Hardening: Four Traps from a Blog Config Audit

It started with something small: one day I tried to open the Baota panel on my server, and the browser just wouldn't. After a round of poking around, the panel turned out to be fine all along — what I did get out of it was a security pass over my blog's Nginx config, and four traps along the way, each of them worth more than those few lines of config. I'm writing it down for anyone else running a static site on Baota + Nginx.

> Note: IPs, domains, ports, and paths in this post are sanitized and replaced with placeholders like `<SERVER_IP>` and `example.com`. Swap in your own values as needed.

<!-- more -->

## 1. "The panel won't open": don't blame the server yet

The panel URL is `http://<SERVER_IP>:<PANEL_PORT>/login`, and the browser won't open it. The first reaction is usually "the server is down / the panel crashed", but I ran a few read-only probes first — ping, a port check, curl — and the results were interesting:

- **ping gets through**, 0% packet loss → the server is online;
- **port 80 is fine**, nginx returns a 301 → the web service is running;
- **the panel port over http: TCP completes the handshake, but the connection is reset right after the request is sent** (`Recv failure: Connection was reset`);
- **the same port over https: the handshake works, and it even hands down the panel's `_ssl` cookie** → the panel process is alive;
- but `https://<SERVER_IP>:<PANEL_PORT>/login` returns **404**.

The truth was two things I had configured long ago and forgotten about:

1. **The panel has SSL enabled**, so `https://` is required; `http://` gets reset outright;
2. **The panel has a "Security Entrance" enabled**, so going straight to `/` or `/login` returns 404 every time — you have to include that dedicated entrance path.

In other words, "won't open" wasn't a failure, it was the wrong way in. A plain conclusion, but one worth taping to the desk: **before you suspect the service is down, use read-only means (ping / port / curl) to pin down exactly which layer is broken.** I was one step away from restarting the panel, or even suspecting an attack.

To recover the entrance path, log in to the server and run:

```bash
cat /www/server/panel/data/admin_path.pl   # View the current security entrance
```

If you'd rather not use the entrance, turn it off:

```bash
rm -f /www/server/panel/data/admin_path.pl
sudo /etc/init.d/bt restart
```

Panel problem solved. But since I was already on the server, I gave the blog's Nginx config a checkup — that's where the traps really began.

## 2. Pitfall 1: One external curl, one wrong "no HSTS" verdict

During the checkup I ran `curl -I` from outside to grab the response headers, saw no `Strict-Transport-Security`, and wrote it into my assessment: "missing security response headers, HSTS not configured."

That conclusion was **wrong**. When I pulled up the actual Nginx config on the server, HSTS had been configured all along — just with fairly basic values.

Why didn't the external probe catch it? Because the domain has multiple entries/sites at once, and the response I got from the public internet wasn't necessarily from the server block actually serving my request. **Lesson: on questions of "is this setting actually in effect", don't conclude from external probing alone — go back to the server, read the real config, and verify with `nginx -T`.** External probing can locate "which layer is broken", but questions like "is the config right" get false negatives from it.

This is the first trap in this post, and the one I should reflect on most: **don't use the absence of observed data to prove the absence of a setting.**

## 3. Pitfall 2: I spent ages editing a config that never served the requests

With the goal of "add security headers + tighten TLS + optimize caching", I edited the site config file Baota generates automatically, `html_example.com.conf`, and added five security headers plus the new TLS settings. `nginx -t` passed, I reloaded, and it went live.

Then I tested from outside again: **not a single** security header showed up. Even the original HSTS was gone.

I thought for a while that the save had failed or been overwritten, so I ran `nginx -T` (dumping the full config actually in effect) — and saw the truth: **the same domain + the same port actually had two server blocks**:

| | Block A, actually in effect | Block B, the one I edited |
|---|---|---|
| Where | Hand-written into the main `nginx.conf` | The vhost file Baota auto-generates |
| server_name | `<apex-domain> www.example.com` | `www.example.com` |
| root | `.../dist` (VitePress output) | `...example.com` (**missing /dist**) |
| Special capability | `/api/` reverse proxy (my own visitor stats) | — |

The key point: **when several server blocks share a name, Nginx uses the one loaded first.** Block A sits in the main config, loaded before Baota's `include vhost/nginx/*.conf`, so it always wins. The block B I'd worked so hard on was **dead config**, never matched at all — and its root was wrong too. If the load order ever changed, the whole site would return 404.

**Lesson: before editing an Nginx config, use `nginx -T` to confirm that the server block you're editing is the one actually in effect.** File saved, syntax valid, reload done — none of that means it took effect.

Two commands are generally enough to pin this kind of problem down:

```bash
# See how many server blocks there are and where listen / server_name / root sit
nginx -T 2>/dev/null | grep -nE "^[[:space:]]*(server[[:space:]]*\{|listen|server_name|location|root)"

# Check whether a domain is being claimed by two blocks
grep -rl "www.example.com" /www/server/panel/vhost/nginx/
```

Once block A was identified, every change that actually mattered went into block A, and block B was simply disabled — the conflict went away with it:

```bash
mv /www/server/panel/vhost/nginx/html_example.com.conf \
   /www/server/panel/vhost/nginx/html_example.com.conf.disabled
nginx -t && nginx -s reload
```

## 4. Pitfall 3: Server-level security headers, swallowed by one location

After adding the five security headers at the `server` level of block A, the home page finally had HSTS — but js/css requests under `/assets/` **still had no security headers**.

It comes down to a counterintuitive Nginx inheritance rule:

> **As soon as a `location` has its own `add_header`, it stops inheriting any `add_header` from the `server` level.**

And the `/assets/` location happens to contain one line, `add_header Cache-Control "public, immutable";` — that one "header for caching" masked the whole set of security headers.

The fix is crude but effective: **in any location that has its own `add_header`, write those security headers out again.**

```nginx
server {
  # ... server-level security headers
  add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
  add_header X-Content-Type-Options "nosniff" always;
  add_header X-Frame-Options "SAMEORIGIN" always;
  add_header Referrer-Policy "strict-origin-when-cross-origin" always;
  add_header Permissions-Policy "geolocation=(), camera=(), microphone=(), payment=()" always;

  # This location has add_header, so the security headers have to be repeated here
  location /assets/ {
    expires 1y;
    add_header Cache-Control "public, immutable";
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Permissions-Policy "geolocation=(), camera=(), microphone=(), payment=()" always;
  }
}
```

**Lesson: when adding response headers to a static site, don't assume server level covers everything. Every location with its own `add_header` needs its own copy.** (`expires` does not count as `add_header` and does not trigger this masking, so caching with `expires` alone is safe.)

## 5. Pitfall 4: Baota's SSL page writes the directives; adding them by hand errors out

While tightening TLS, I changed `ssl_protocols` from `TLSv1.1 TLSv1.2` to `TLSv1.2 TLSv1.3` and swapped `ssl_ciphers` for a modern suite. `nginx -t` blew up on the spot:

```
nginx: [emerg] "ssl_ciphers" directive is duplicate ...
```

The reason: **Baota's SSL settings page automatically writes `ssl_protocols` / `ssl_ciphers` into the site config.** I had left the defaults in the panel and also hand-written a line in the file, so the same server block ended up with two — Nginx allows only one.

The rule: **within one server block, keep exactly one line each of `ssl_protocols` and `ssl_ciphers`.** Configure them in the panel or in the file — pick one, don't touch both.

While I was at it, the tightened modern TLS config:

```nginx
ssl_protocols TLSv1.2 TLSv1.3;
ssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305:!aNULL:!MD5:!3DES;
ssl_prefer_server_ciphers off;
ssl_session_tickets off;
```

The changes that matter: drop outdated TLS 1.1, drop the weak 3DES ciphers, turn off session tickets.

## 6. Two optimizations I threw in

**Static asset caching.** VitePress build output lives under `/assets/` and its filenames carry a content hash (change the content and the hash changes), so it can safely be cached for a year — no need to leave js/css at the default 12 hours. That's the `expires 1y` + `immutable` block above.

**Apex domain normalized to www.** If the apex `example.com` and `www.example.com` serve the same content, that's a duplicate URL. The ideal setup is a 301 from the apex to www. But watch one trap: **if your server block already says `server_name example.com www.example.com;`, adding a separate apex redirect block causes a conflicting server name.** The right move is to split, not to add — change the main block's server_name to just `www.example.com`, then put a redirect-only block of its own:

```nginx
# Apex domain: redirect only, no add_header — keep it clean
server {
  listen 80;
  listen 443 ssl;
  http2 on;
  server_name example.com;
  ssl_certificate     /www/server/panel/vhost/cert/example.com/fullchain.pem;
  ssl_certificate_key /www/server/panel/vhost/cert/example.com/privkey.pem;
  return 301 https://www.example.com$request_uri;
}
```

> Prerequisite: the certificate must cover both the apex and www, or https on the apex throws a certificate error. Confirm that before adding the block, or manually verify that the certificate at `curl -sI https://example.com/` is valid.

**About brotli:** I looked it up, thought it over, and decided **not to do it**. Most Nginx builds that ship with Baota don't compile in the `ngx_brotli` module, so carelessly writing `brotli on;` makes `nginx -t` fail outright; enabling it means recompiling Nginx. I already have gzip + one-year caching, and the little extra brotli would buy isn't worth the cost and risk. **Tinkering has to add up; if the payoff isn't clear, leave it alone.** To check whether it's supported: `nginx -V 2>&1 | grep brotli` — no output means it wasn't compiled in.

## 7. Post-launch verification checklist

After the changes, don't just trust "I got it right" — test each item. These are the commands I actually used to wrap this up:

```bash
# 0. Syntax + graceful reload (use reload, not restart, to avoid dropping connections for an instant)
nginx -t && nginx -s reload

# 1. Security headers (check both the home page and static assets)
curl -skI https://www.example.com/ | grep -iE "strict-transport|x-frame|x-content-type|referrer|permissions"

# 2. Does HTTP redirect to HTTPS?
curl -sI -m 10 http://www.example.com/ | grep -iE "HTTP/|location"

# 3. Does the apex domain normalize to www?
curl -sI -m 10 https://example.com/ | grep -iE "HTTP/|location"

# 4. Static asset caching
curl -skI https://www.example.com/assets/xxx.js | grep -iE "cache-control"

# 5. TLS 1.1 should be rejected (a handshake failure is the correct result)
echo | openssl s_client -connect www.example.com:443 -tls1_1 2>&1 | head -3
```

All five green, and only then is it really fixed. This time the security headers were in place on both the home page and `/assets/`, HTTP→HTTPS and apex→www were clean 301s, TLS 1.1 was rejected, and performance held steady.

## 8. Appendix: manual renewal for the 90-day free certificate

My domain's DNS and certificate are both at the same cloud provider (a free certificate, expiring every 90 days). I ended up choosing **manual renewal** rather than setting up acme.sh — I didn't want to bring in another set of scripts and AccessKey credentials for it. The routine is fixed now; when it comes due, I follow it:

1. **Request a new certificate in the cloud console**, entering **both the apex domain and www**; if DNS is at the same provider, validation passes automatically.
2. **Download the Nginx-format** certificate bundle (a zip containing `.pem` and `.key`).
3. **Back up the old certificates first**:
   ```bash
   cd /www/server/panel/vhost/cert/example.com/
   cp fullchain.pem fullchain.pem.bak.$(date +%s)
   cp privkey.pem   privkey.pem.bak.$(date +%s)
   ```
4. **Overwrite the corresponding files** (the key is that the filenames must match the names hard-coded in `ssl_certificate(_key)` in `nginx.conf` — usually renaming `.pem → fullchain.pem` and `.key → privkey.pem`).
5. **Test and reload**: `nginx -t && nginx -s reload`.
6. **Verify the expiry date** has moved out to three months from now:
   ```bash
   echo | openssl s_client -connect www.example.com:443 -servername www.example.com 2>/dev/null | openssl x509 -noout -enddate
   ```

Two reminders:

- **Don't wait until it has expired to swap it** — for those days the browser throws up a red warning. I set myself a **calendar reminder every 80 days**, leaving a 10-day buffer.
- **Don't click Save on Baota's "Site SSL" page at any point during renewal**, or Baota may generate the same-named vhost again and bring back the Pitfall 2 conflict. Just overwrite the two certificate files directly in the "Files" manager.

Worth noting: **not a single character of `nginx.conf` changes through this whole process.** The config references a **fixed certificate file path**, so renewal is really just replacing those two files — and that is exactly the payoff from having cleaned up the config in the first place.

## Closing

On today's trip, the panel was never broken from start to finish. Everything genuinely valuable came from the Nginx hardening that followed, and none of the four traps was one I could have avoided by simply assuming I knew better:

- An external probe not seeing HSTS doesn't mean the server doesn't set it — **read the real config, not just the observations**;
- Editing the file, passing syntax, reloading — none of that means it took effect — **use `nginx -T` to confirm which block is actually hit**;
- Security headers written at server level can be swallowed whole by a location with its own `add_header`;
- The panel GUI and hand-written config can fight inside the same file — **one directive, one copy per server block**.

For an application-layer developer, these low-level Nginx rules stay invisible until you touch the config — and then they jump out one by one to teach you a lesson. Writing down the process has been far more useful than accumulating a "good enough to run" config of my own.
