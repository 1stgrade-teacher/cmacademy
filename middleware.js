// 사이트 전체 입장 코드 확인 (Vercel 환경변수 SITE_CODE 가 있을 때만 작동)
// - SITE_CODE 를 지우면 누구나 볼 수 있는 예전 상태로 돌아갑니다.
// - 어떤 오류가 나도 사이트가 멈추지 않도록, 오류 시에는 그냥 통과시킵니다.
export const config = { matcher: "/((?!api/|_vercel/).*)" };

// 메인 첫 화면(랜딩)은 누구나 볼 수 있고, 하위 폴더로 들어갈 때부터 입장 코드를 묻습니다.
const OPEN = ["/", "/index.html", "/parent.html", "/parent", "/r", "/parent-sw.js", "/student-sw.js", "/student-manifest.json", "/badge-96.png", "/plus.html", "/consult", "/consult.html", "/admin/consult-sw.js", "/admin/consult-manifest.json", "/style.css", "/logo.webp", "/gate.html", "/learn-check.js", "/manifest.json", "/favicon-32.png", "/apple-touch-icon.png", "/icon-192.png", "/icon-512.png", "/icon-maskable-512.png", "/check-manifest.json", "/check-icon-192.png", "/check-icon-512.png", "/check-icon-maskable-512.png", "/check-apple-touch-icon.png", "/check-favicon-32.png"];

function pass() {
  return new Response(null, { headers: { "x-middleware-next": "1" } });
}

// 강의 음성(mp3 등)은 용량이 커서 Cloudflare R2 에서 내려받게 합니다. (Vercel 전송량 절약)
// - 입장 코드 확인을 통과한 요청만 R2 로 넘기므로, 코드 없는 사람은 예전처럼 막힙니다.
// - R2_AUDIO_BASE 환경변수(비밀 접두사 포함 주소)가 없으면 아무것도 하지 않고 예전처럼 동작합니다.
// - R2_AUDIO_SCOPE 환경변수(기본 /_redirect-test/)로 적용 범위를 정합니다. 전체 적용은 "/" 로 설정.
const AUDIO_RE = /\.(mp3|m4a|wav|ogg|aac)$/i;
function audioRedirect(url) {
  const base = ((typeof process !== "undefined" && process.env && process.env.R2_AUDIO_BASE) || "").trim().replace(/\/+$/, "");
  if (!base || !AUDIO_RE.test(url.pathname)) return null;
  const scope = ((typeof process !== "undefined" && process.env && process.env.R2_AUDIO_SCOPE) || "/_redirect-test/").trim();
  if (url.pathname.indexOf(scope) !== 0) return null;
  return new Response(null, { status: 307, headers: { Location: base + url.pathname, "Cache-Control": "private, max-age=3600" } });
}

async function token(code) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("cmacademy-site-v1"));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export default async function middleware(request) {
  try {
    // 문제은행(정답 포함)·관리 도구 폴더는 사이트에서 직접 열 수 없음 (서버만 읽음)
    const p0 = new URL(request.url).pathname;
    if (/^\/(exam-bank|tools|\.github)(\/|$)/i.test(p0)) return new Response("Not found", { status: 404 });
    const code = (typeof process !== "undefined" && process.env && process.env.SITE_CODE || "").trim();
    const url = new URL(request.url);
    if (code && OPEN.indexOf(url.pathname) < 0) {
      const cookie = request.headers.get("cookie") || "";
      const m = cookie.match(/(?:^|;\s*)cm_site=([0-9a-f]{64})/);
      if (!(m && m[1] === (await token(code)))) {
        // 입장 전: 페이지 요청은 입장 화면으로, 그 밖의 파일 요청은 거절
        const wantsPage = request.method === "GET" && (request.headers.get("accept") || "").includes("text/html");
        if (wantsPage) {
          const to = new URL("/gate.html", url);
          to.searchParams.set("next", url.pathname + url.search);
          return Response.redirect(to.toString(), 302);
        }
        return new Response("입장 코드가 필요해요.", { status: 401, headers: { "Cache-Control": "no-store" } });
      }
    }
    return audioRedirect(url) || pass();
  } catch (e) {
    return pass();
  }
}
