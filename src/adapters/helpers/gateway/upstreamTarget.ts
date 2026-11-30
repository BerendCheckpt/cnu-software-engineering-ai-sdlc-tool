/**
 * The upstream URL for an incoming request target: scheme, host and port always come from the configured `upstream`,
 * only the path and query come from the request. The request target must be origin-form (`/path?query`), so an
 * absolute URL (`http://evil`), a protocol-relative one (`//evil`), backslashes and `.`/`..` segments (plain or
 * percent-encoded) are refused; every path segment is re-encoded so it cannot leave its place in the path.
 */
export function upstreamTarget(upstream: URL, requestTarget: string): URL {
  const queryAt = requestTarget.indexOf("?");
  const rawPath = queryAt === -1 ? requestTarget : requestTarget.slice(0, queryAt);
  const query = queryAt === -1 ? "" : requestTarget.slice(queryAt);
  if (!rawPath.startsWith("/") || rawPath.startsWith("//") || rawPath.includes("\\")) {
    throw new Error(`refused request target: ${JSON.stringify(requestTarget)}`);
  }

  const segments = rawPath.slice(1).split("/").map((raw) => {
    let segment: string;
    try {
      segment = decodeURIComponent(raw);
    } catch {
      throw new Error(`refused request target: ${JSON.stringify(requestTarget)}`);
    }
    if (segment === "." || segment === ".." || /[/\\]/.test(segment)) {
      throw new Error(`refused request target: ${JSON.stringify(requestTarget)}`);
    }
    return encodeURIComponent(segment);
  });

  const target = new URL(`${upstream.origin}/${segments.join("/")}`);
  target.search = query;
  if (target.origin !== upstream.origin) throw new Error(`refused request target: ${JSON.stringify(requestTarget)}`);
  return target;
}
