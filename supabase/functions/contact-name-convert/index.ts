import { handleContactNameConversion } from "../../../lib/contact-name-assist-server.js";
import { withCoachBriefBrowserCors } from "../../../lib/coach-brief-browser-cors.js";

Deno.serve((request) => withCoachBriefBrowserCors(request,
  (input: Request) => handleContactNameConversion(input, { getEnv: (name: string) => Deno.env.get(name) })));
