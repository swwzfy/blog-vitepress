---
title: 宝塔 + Nginx 加固实录：一次博客配置体检踩的四个坑
date: 2026-12-25
tags: [服务器运维, 安全]
description: 从「宝塔面板打不开」一路排查到给博客 Nginx 做安全加固，记录了 HSTS 误判、双 server 块互相遮蔽、add_header 继承陷阱、宝塔 SSL 指令重复四个坑，外加一份验证清单和 90 天证书手动续期流程。
tldr: 面板打不开是个乌龙；顺手给博客 Nginx 做了安全加固，踩了 HSTS 误判、双 server 块、add_header 继承、宝塔 SSL 重复四个坑。
---

# 宝塔 + Nginx 加固实录：一次博客配置体检踩的四个坑

起因很小：一天想登服务器上的宝塔面板，浏览器却怎么都打不开。折腾了一圈，面板其实一点事没有，反倒是顺带给自己的博客 Nginx 做了一次安全加固，中途踩了四个坑，每个都比那几行配置值钱。记录下来，给同样用宝塔 + Nginx 跑静态站的人参考。

> 说明：文中的 IP、域名、端口、路径都已做脱敏，替换成 `<服务器IP>`、`example.com` 之类的占位符，你按自己实际情况替换即可。

<!-- more -->

## 一、"面板打不开"：先别急着怀疑服务器

面板地址是 `http://<服务器IP>:<面板端口>/login`，浏览器打不开。第一反应往往是"服务器挂了 / 面板崩了"，但我先做了几个只读探测——ping、测端口、curl——结果很有意思：

- **ping 通**，0% 丢包 → 服务器在线；
- **80 端口正常**，nginx 返回 301 → Web 服务在跑；
- **面板端口用 http 访问，TCP 能握手，但发完请求就被 reset**（`Recv failure: Connection was reset`）；
- **同一端口用 https 访问，能握手，还下发了面板的 `_ssl` cookie** → 面板进程活着；
- 但 `https://<服务器IP>:<面板端口>/login` 返回 **404**。

真相是两件早就配置好、被我忽略的事：

1. **面板开启了 SSL**，所以必须用 `https://`，用 `http://` 会被直接重置；
2. **面板开启了「安全入口」**，直接访问 `/` 或 `/login` 一律 404，必须带上那串专属入口路径。

也就是说，"打不开"不是故障，是访问方式不对。结论很朴素但值得贴在桌上：**怀疑服务挂了之前，先用只读手段（ping / 端口 / curl）把"到底哪一层断了"定位清楚。** 我差点就要去重启面板、甚至怀疑是不是被攻击了。

要找回入口路径，登服务器执行：

```bash
cat /www/server/panel/data/admin_path.pl   # 查看当前安全入口
```

不想用入口就关掉它：

```bash
rm -f /www/server/panel/data/admin_path.pl
sudo /etc/init.d/bt restart
```

面板问题解决。但既然登上了服务器，我顺手对博客的 Nginx 配置做了一次体检——坑这才真正开始。

## 二、坑 1：只凭外部 curl 探测，我误判了「没有 HSTS」

体检时我从外网 `curl -I` 抓响应头，发现没有 `Strict-Transport-Security`，于是写进评估报告："缺少安全响应头，HSTS 未配置"。

这个结论是**错的**。等把服务器上真实的 Nginx 配置贴出来一看，HSTS 早就配着了，只是值写得比较基础。

为什么外网探测抓不到？因为域名同时存在多个入口/站点，我从公网抓到的那份响应，未必是真实承载我请求的那个 server 块。**教训：涉及"配置项到底有没有生效"的判断，不能只靠外部探测下结论，一定要回到服务器看真实配置、用 `nginx -T` 验证。** 外部探测能定位"哪一层不通"，但"配置对不对"这种问题它会给假阴性。

这是我这篇里第一个、也尤其该反省的坑：**别用观测数据的缺失，去证明配置的不存在。**

## 三、坑 2：改了半天配置，请求根本没走这里

带着"补安全头 + 收紧 TLS + 优化缓存"的目标，我直接编辑了宝塔自动生成的站点配置文件 `html_example.com.conf`，把五条安全头和新的 TLS 参数加进去，`nginx -t` 通过、reload、上线。

结果外部再测，安全头**一条都没出现**，连原来的 HSTS 都没了。

我一度以为是没保存成功或被覆盖，跑 `nginx -T`（把实际生效的全部配置 dump 出来）一看，真相是：**同一个域名 + 同一个端口，实际上有两个 server 块**：

| | 实际生效的块 A | 我改的那个块 B |
|---|---|---|
| 位置 | 手写进主配置 `nginx.conf` | 宝塔自动生成的 vhost 文件 |
| server_name | `<裸域> www.example.com` | `www.example.com` |
| root | `.../dist`（VitePress 产物） | `...example.com`（**少了 /dist**） |
| 特有能力 | `/api/` 反代（自建访客统计） | —— |

关键点：**Nginx 对同名的多个 server 块，用"先加载"的那个。** 块 A 写在主配置里、加载顺序在宝塔 `include vhost/nginx/*.conf` 之前，所以它总是先命中。我辛辛苦苦改的块 B 是**死配置**，压根没被命中——而且它的 root 还写错了，万一哪天加载顺序变了，整站直接 404。

**教训：改 Nginx 配置之前，先用 `nginx -T` 确认"我改的这个 server 块，到底是不是实际生效的那个"。** 文件保存了、语法对了、reload 了，都不等于生效。

排查这类问题，两条命令基本够定位：

```bash
# 看有几个 server 块、listen / server_name / root 分别在哪
nginx -T 2>/dev/null | grep -nE "^[[:space:]]*(server[[:space:]]*\{|listen|server_name|location|root)"

# 确认某个域名是不是被两个块抢
grep -rl "www.example.com" /www/server/panel/vhost/nginx/
```

定位到块 A 之后，真正该做的改动都落在块 A，块 B 直接停用，冲突也一并消失：

```bash
mv /www/server/panel/vhost/nginx/html_example.com.conf \
   /www/server/panel/vhost/nginx/html_example.com.conf.disabled
nginx -t && nginx -s reload
```

## 四、坑 3：安全头写在 server 级，却被一个 location「吃掉」了

把五条安全头加到块 A 的 `server` 级之后，首页终于有了 HSTS，但 `/assets/` 下的 js/css 请求**依然没有安全头**。

这是 Nginx 一条反直觉的继承规则：

> **只要某个 `location` 里出现了自己的 `add_header`，它就不再从 `server` 级继承任何 `add_header`。**

而 `/assets/` 那个 location 里恰好有一行 `add_header Cache-Control "public, immutable";`——就是这个"给缓存用的头"，把整组安全头给屏蔽了。

修法简单粗暴但有效：**在自带 `add_header` 的 location 里，把那几条安全头重复写一遍。**

```nginx
server {
  # ... server 级安全头
  add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
  add_header X-Content-Type-Options "nosniff" always;
  add_header X-Frame-Options "SAMEORIGIN" always;
  add_header Referrer-Policy "strict-origin-when-cross-origin" always;
  add_header Permissions-Policy "geolocation=(), camera=(), microphone=(), payment=()" always;

  # 这个 location 有 add_header，必须把安全头再写一遍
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

**教训：给静态站加响应头，别想当然地以为写在 server 级就全站覆盖。每个自带 `add_header` 的 location 都要重复一份。**（`expires` 指令不算 `add_header`，不会触发这个屏蔽，所以纯用 `expires` 做缓存是安全的。）

## 五、坑 4：宝塔 SSL 页会自动写指令，手动再加就报错

收紧 TLS 时我把 `ssl_protocols` 从 `TLSv1.1 TLSv1.2` 改成 `TLSv1.2 TLSv1.3`、`ssl_ciphers` 换成现代套件，结果 `nginx -t` 直接崩：

```
nginx: [emerg] "ssl_ciphers" directive is duplicate ...
```

原因：**宝塔面板的 SSL 设置页会自动往站点配置写 `ssl_protocols` / `ssl_ciphers`。** 我既在面板留了默认值，又在文件里手写了一条，同一 server 块内就出现了两行——Nginx 只允许一份。

处理原则：**同一 server 块内，`ssl_protocols` 和 `ssl_ciphers` 各只能保留 1 行。** 要么在面板里配、要么在文件里配，二选一，别两边都动。

顺带把 TLS 收紧成现代配置：

```nginx
ssl_protocols TLSv1.2 TLSv1.3;
ssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305:!aNULL:!MD5:!3DES;
ssl_prefer_server_ciphers off;
ssl_session_tickets off;
```

改动要点：去掉过时的 TLS 1.1、去掉弱加密套件 3DES、关掉 session tickets。

## 六、顺手做的两件优化

**静态资源缓存。** VitePress 构建产物在 `/assets/` 下、文件名自带内容哈希（内容变了哈希就变），可以放心缓存一年，不用像默认那样只给 js/css 12 小时。就是上面那段 `expires 1y` + `immutable`。

**裸域归一到 www。** 裸域 `example.com` 和 `www.example.com` 若能打开同一份内容，属于重复 URL。理想做法是裸域 301 到 www。但注意一个坑：**如果你的 server 块本来就写了 `server_name example.com www.example.com;`，再单独加一个裸域跳转块会造成 conflicting server name**。正确做法是"拆"不是"加"——把主块的 server_name 改成只留 `www.example.com`，再单独放一个纯跳转块：

```nginx
# 裸域：只负责跳转，不写 add_header，保持干净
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

> 前提：证书必须同时覆盖裸域和 www，否则裸域 https 会报证书错误。加之前先确认，或者手动验证 `curl -sI https://example.com/` 的证书是否有效。

**关于 brotli：** 我查了一下，想了一圈，决定**不做**。宝塔自带的 Nginx 大多没编译 `ngx_brotli` 模块，贸然写 `brotli on;` 会让 `nginx -t` 直接失败；要开就得重新编译 Nginx。而我已经有 gzip + 一年缓存，再上 brotli 那点收益不值得这个成本和风险。**折腾技术要算账，收益不明确就不动。** 确认是否支持：`nginx -V 2>&1 | grep brotli`，无输出就是没编。

## 七、上线后的验证清单

改完别只信"我改对了"，逐项实测。下面是这次真正用来收尾的命令：

```bash
# 0. 语法 + 平滑重载（用 reload，不要用 restart，避免瞬间断连接）
nginx -t && nginx -s reload

# 1. 安全头（首页 + 静态资源都要查）
curl -skI https://www.example.com/ | grep -iE "strict-transport|x-frame|x-content-type|referrer|permissions"

# 2. HTTP 是否跳 HTTPS
curl -sI -m 10 http://www.example.com/ | grep -iE "HTTP/|location"

# 3. 裸域是否归一到 www
curl -sI -m 10 https://example.com/ | grep -iE "HTTP/|location"

# 4. 静态资源缓存
curl -skI https://www.example.com/assets/xxx.js | grep -iE "cache-control"

# 5. TLS 1.1 应被拒绝（返回握手失败才对）
echo | openssl s_client -connect www.example.com:443 -tls1_1 2>&1 | head -3
```

五项全绿，才算真的改好了。这次首页和 `/assets/` 的安全头都到位，HTTP→HTTPS、裸域→www 都是干净的 301，TLS 1.1 已拒，性能也稳。

## 八、附：90 天免费证书的手动续期流程

我的域名 DNS 和证书都在同一家云厂商（免费证书，90 天到期）。后来选了**手动续期**而不是配 acme.sh 自动续——不想为此再引入一套脚本和 AccessKey 凭证。这套流程固定下来，到期照着走：

1. **云控制台重新申请证书**，域名**同时填裸域和 www 两个**；如果 DNS 就在同一家，验证会自动通过。
2. **下载 Nginx 格式**证书包（zip，内含 `.pem` 和 `.key`）。
3. **先备份旧证书**：
   ```bash
   cd /www/server/panel/vhost/cert/example.com/
   cp fullchain.pem fullchain.pem.bak.$(date +%s)
   cp privkey.pem   privkey.pem.bak.$(date +%s)
   ```
4. **覆盖对应文件**（关键是文件名要和 `nginx.conf` 里 `ssl_certificate(_key)` 写死的名字对上，一般是重命名 `.pem → fullchain.pem`、`.key → privkey.pem`）。
5. **测试并重载**：`nginx -t && nginx -s reload`。
6. **验证到期日**已刷新成三个月后：
   ```bash
   echo | openssl s_client -connect www.example.com:443 -servername www.example.com 2>/dev/null | openssl x509 -noout -enddate
   ```

两个提醒：

- **别等过期了才换**，过期那几天浏览器直接红牌。我给自己设了**每 80 天一次的日历提醒**，留 10 天缓冲。
- **续证书全程别在宝塔的「站点 SSL」页点保存**，否则宝塔可能又生成同名 vhost，把坑 2 的冲突带回来。用「文件」管理器直接覆盖那两个证书文件就好。

值得一提的是：**整个过程 `nginx.conf` 一个字都不用改。** 因为配置里引用的是**固定的证书文件路径**，续期的本质只是把那两个文件替换掉——这也正是当初把配置理清的好处。

## 写在结尾

今天这趟，面板从头到尾就没坏，真正有价值的收获全在后面的 Nginx 加固上，而四个坑没有一个是我"想当然能避开"的：

- 外部探测看不到 HSTS，不代表服务器没配——**看真实配置，别只看观测数据**；
- 改文件、语法过、reload 了，不代表生效——**`nginx -T` 确认命中的块**；
- server 级写的安全头，可能被一个带 `add_header` 的 location 整个吃掉；
- 面板 GUI 和手写配置会在同一份文件里打架——**同一条指令一个 server 块只留一份**。

对应用层的开发者来说，Nginx 这些底层规则平时看不见，一旦要动配置，它们就会挨个跳出来教你做人。把踩坑过程写下来，比自己攒个"能跑就行"的配置有用得多。
