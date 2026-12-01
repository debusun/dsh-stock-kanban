/**
 * 请求访问控制（模式参考 dsh-quota-watch、dsh-m host.ts 守卫式委派，MIT）。
 *
 * - DSH <= 0.2.2：官方信任检查 connection.requestRejection（Connection 指纹围栏，
 *   DNS rebinding 免疫）守卫式委派；官方检查抛错一律 fail-closed 403（warn 一次）。
 * - DSH >= 0.2.3（issue #1）：Connection 移除 requestRejection，Host/Origin/
 *   sec-fetch-site 信任检查前移到框架 api-request-trust（路由匹配后、凭据校验前），
 *   部署侧另有 front-door 认证（Caddy）。官方检查缺席时回落插件自带的同源校验
 *   （isSameOriginRequest：跨站拒 / Origin-Host 匹配放行 / 无 Origin 的运维客户端放行——
 *   与 0.2.2 本地 curl 健康检查同一 norm），不再 fail-closed 403；模式切换 warn 一次。
 *   纯 Host 回环判定由 0.2.3 框架层主责（非回环 Host 在框架即被拦），插件层不再重复。
 * - 写路由：信任检查之外再强制同源（sec-fetch-site + Origin/Host 双校验），纵深防御。
 */

/** 官方信任检查的守卫式委派：返回 401 | 403 | undefined（undefined = 放行） */
export function createTrustGuard(ctx, logger = console) {
  let warned = false;
  const warnOnce = (err) => {
    if (warned) return;
    warned = true;
    logger?.warn?.("stock-kanban: 官方 connection.requestRejection 缺席 → 回落同源校验（issue #1 两代兼容）");
    if (err) logger?.warn?.(err);
  };
  return (req) => {
    // 非抛式服务查询（cordis Local 对未注入属性的直接读取会抛，不得用作探测）。
    // 服务整体缺席也按 0.2.3 形态回落，不再 fail-closed（issue #1：全路由 403 根因）。
    let connection;
    try {
      connection = ctx?.get?.("connection");
    } catch {
      connection = undefined;
    }
    const reject = connection?.requestRejection;
    if (typeof reject === "function") {
      try {
        return reject.call(connection, { headers: req.headers }) ?? undefined;
      } catch (err) {
        warnOnce(err);
        return 403;
      }
    }
    warnOnce(undefined);
    return isSameOriginRequest(req) ? undefined : 403;
  };
}

export function isSameOriginRequest(req) {
  if (req.headers["sec-fetch-site"] === "cross-site") return false;
  const origin = req.headers.origin;
  if (origin === undefined || origin === null || origin === "") {
    const site = req.headers["sec-fetch-site"];
    return site === undefined || site === "same-origin" || site === "same-site" || site === "none";
  }
  const host = req.headers.host;
  if (typeof host !== "string" || host === "") return false;
  try {
    const parsed = new URL(origin);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.host === host;
  } catch {
    return false;
  }
}
