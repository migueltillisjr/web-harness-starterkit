// web_harness_starterkit Worker entry point: the chat API under /api/chat/*, static files (public/) for everything else.
import {isChatPath, chatResponse} from './chat.js';

export default {
  async fetch(request, env, ctx) {
    const {pathname} = new URL(request.url);
    if (isChatPath(pathname)) return chatResponse(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
};
