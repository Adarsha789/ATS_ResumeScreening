/**
 * A browser without JavaScript: keeps cookies, follows redirects, and submits forms the way a no-JS browser
 * does (server-action forms carry their action id in hidden inputs), so it also proves progressive enhancement.
 */
export const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3100";

const decode = (s: string) => s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const attr = (tag: string, name: string) => {
  const m = tag.match(new RegExp(`\\s${name.replace(/[$]/g, "\\$")}="([^"]*)"`));
  return m ? decode(m[1]) : null;
};

export interface Page { status: number; url: string; html: string; headers: Headers }

export class Browser {
  cookies = new Map<string, string>();

  private store(res: Response) {
    for (const line of res.headers.getSetCookie()) {
      const [pair, ...attrs] = line.split(";");
      const [name, ...v] = pair.trim().split("=");
      const expired = attrs.some((a) => /max-age=0\b/i.test(a.trim()) || /expires=thu, 01 jan 1970/i.test(a.trim()));
      if (expired || v.join("=") === "") this.cookies.delete(name); else this.cookies.set(name, v.join("="));
    }
  }

  private header() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  async request(path: string, init: RequestInit = {}, follow = true): Promise<Page> {
    let url = new URL(path, BASE).toString();
    let method = init.method ?? "GET";
    let body = init.body;
    for (let hops = 0; hops < 10; hops++) {
      const headers = new Headers(init.headers);
      headers.set("cookie", this.header());
      if (method !== "GET") headers.set("origin", new URL(BASE).origin);
      const res = await fetch(url, { method, body, headers, redirect: "manual" });
      this.store(res);
      const location = res.headers.get("location");
      if (follow && location && [301, 302, 303, 307, 308].includes(res.status)) {
        url = new URL(location, url).toString();
        if (res.status === 303 || res.status === 302) { method = "GET"; body = undefined; }
        continue;
      }
      return { status: res.status, url, html: await res.text(), headers: res.headers };
    }
    throw new Error("too many redirects");
  }

  get(path: string) {
    return this.request(path);
  }

  /** Submit the form on `page` whose HTML contains `marker`, with these fields (files as File). */
  async submit(page: Page, marker: string, fields: Record<string, string | File | File[]>): Promise<Page> {
    const forms = [...page.html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)].map((m) => m[0]);
    const html = forms.find((f) => f.includes(marker));
    if (!html) throw new Error(`no form containing ${marker} on ${page.url}`);
    const open = html.match(/^<form\b[^>]*>/)![0];
    const data = new FormData();
    for (const input of html.match(/<input\b[^>]*>/g) ?? []) {
      const name = attr(input, "name");
      const type = attr(input, "type") ?? "text";
      if (!name || name in fields || type === "file") continue;
      if ((type === "checkbox" || type === "radio") && !/\schecked(=|\s|>|\/)/.test(input)) continue;
      data.append(name, attr(input, "value") ?? "");
    }
    for (const select of html.match(/<select\b[^>]*>[\s\S]*?<\/select>/g) ?? []) {
      const name = attr(select.match(/^<select\b[^>]*>/)![0], "name");
      if (!name || name in fields) continue;
      const options = select.match(/<option\b[^>]*>/g) ?? [];
      const chosen = options.find((o) => /\sselected(=|\s|>|\/)/.test(o)) ?? options[0];
      if (chosen) data.append(name, attr(chosen, "value") ?? "");
    }
    for (const area of html.match(/<textarea\b[^>]*>[\s\S]*?<\/textarea>/g) ?? []) {
      const name = attr(area.match(/^<textarea\b[^>]*>/)![0], "name");
      if (name && !(name in fields)) data.append(name, decode(area.replace(/^<textarea\b[^>]*>\n?/, "").replace(/<\/textarea>$/, "")));
    }
    for (const [k, v] of Object.entries(fields)) for (const item of Array.isArray(v) ? v : [v]) data.append(k, item);
    const action = attr(open, "action");
    const target = action && !action.startsWith("javascript:") ? new URL(action, page.url).toString() : page.url;
    return this.request(target, { method: "POST", body: data });
  }
}

/** Visible text of a page, for assertions that should not match markup or the RSC payload. */
export function text(html: string): string {
  return decode(html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<style[\s\S]*?<\/style>/g, " ")
    .replace(/<[^>]+>/g, " ").replace(/<!-- -->/g, "")).replace(/\s+/g, " ");
}
