import {execFile} from "node:child_process";
import {lstat} from "node:fs/promises";
import {homedir} from "node:os";
import {promisify} from "node:util";

const exec = promisify(execFile);
const sessionName = "osher-web";
const limit = 8;
const windowPattern = /^@[0-9]{1,10}$/;
const rowPattern = /^(\$[0-9]{1,10}) (@[0-9]{1,10}) ([0-9]{1,10}) ([01])$/;
export function parseWindows(output) {
  const rows = output.trim().split("\n");
  const tabs = [];
  let session, active = 0;
  const ids = new Set();
  for (const row of rows) {
    const match = row.match(rowPattern);
    if (!match || (session && session !== match[1]) || ids.has(match[2])) throw new Error("Invalid workspace state");
    session = match[1];
    ids.add(match[2]);
    if (match[4] === "1") active++;
    tabs.push({id:match[2],index:Number(match[3]),active:match[4]==="1"});
  }
  if (active !== 1) throw new Error("Invalid workspace selection");
  return {session,tabs};
}

export function createTmuxRunner({uid = process.getuid(), run = exec, inspect = lstat} = {}) {
  if (!Number.isSafeInteger(uid) || uid <= 0) throw new Error("Expected non-root terminal owner");
  const dir = "/tmp/tmux-" + uid;
  const socket = dir + "/osher-web-admin";
  return async (...args) => {
    const parent = await inspect(dir);
    const file = await inspect(socket);
    if (!parent.isDirectory() || parent.uid !== uid || (parent.mode & 0o077) ||
        !file.isSocket() || file.uid !== uid) throw new Error("Unexpected workspace socket");
    return (await run("/usr/bin/tmux", ["-S",socket,...args], {
      encoding:"utf8", timeout:1800, maxBuffer:16384,
      env:{HOME:homedir(),PATH:"/usr/bin:/bin",LC_ALL:"C",TERM:"dumb"}
    })).stdout;
  };
}

export function createWorkspaceHandler({origin, run} = {}) {
  let busy = false;
  const json = (res, status, payload) => {
    res.writeHead(status, {"Content-Type":"application/json","Cache-Control":"no-store",
      "X-Content-Type-Options":"nosniff"});
    return res.end(JSON.stringify(payload));
  };
  const list = async () => parseWindows(await run("list-windows","-t","="+sessionName,
    "-F","#{session_id} #{window_id} #{window_index} #{window_active}"));
  return async (req,res) => {
    if (!["/workspace-tabs","/workspace-tabs/new","/workspace-tabs/select","/workspace-tabs/close"].includes(req.url)) return false;
    if (!run) { json(res,404,{error:"disabled"}); return true; }
    const listing = req.url === "/workspace-tabs";
    const selecting = req.url === "/workspace-tabs/select";
    const closing = req.url === "/workspace-tabs/close";
    if (req.method !== (listing ? "GET" : "POST")) { json(res,405,{error:"method"}); return true; }
    if (!listing && (req.headers.origin !== origin || req.headers["x-osher-workspace"] !== "1" ||
        req.headers["transfer-encoding"] || (req.headers["content-length"] && req.headers["content-length"] !== "0"))) {
      json(res,403,{error:"request"}); return true;
    }
    const id = req.headers["x-osher-window"];
    if ((selecting || closing) && (typeof id !== "string" || !windowPattern.test(id))) {
      json(res,400,{error:"window"}); return true;
    }
    if (busy) { json(res,429,{error:"busy"}); return true; }
    busy = true;
    try {
      let state = await list();
      if (selecting || closing) {
        if (!state.tabs.some(tab => tab.id === id)) { json(res,404,{error:"window"}); return true; }
        const target = state.session+":"+id;
        if (closing) {
          if (state.tabs.length <= 1) { json(res,409,{error:"last"}); return true; }
          // Re-check in tmux's own command queue: panes can exit outside this
          // handler's busy guard. Never kill a window shared by another session.
          // -F evaluates a tmux format, not a shell command.
          const guard = "#{&&:#{==:#{session_id},"+state.session+"},#{&&:#{==:#{window_id},"+id+
            "},#{&&:#{>:#{session_windows},1},#{==:#{window_linked},0}}}}";
          await run("if-shell","-F","-t",target,guard,"kill-window -t '"+target+"'");
          state = await list();
          if (state.tabs.some(tab => tab.id === id)) { json(res,409,{error:"close-conflict"}); return true; }
          json(res,200,{tabs:state.tabs,atLimit:state.tabs.length>=limit});
          return true;
        }
        await run("select-window","-t",target);
      } else if (!listing) {
        if (state.tabs.length >= limit) { json(res,409,{error:"limit"}); return true; }
        // Spawn an ordinary Bash under the existing tmux server UID. Neither
        // the shell, working directory, session nor name is supplied by HTTP.
        const created = (await run("new-window","-P","-F","#{window_id}","-t",state.session+":",
          "-n","Workspace","-c",homedir(),"/bin/bash","-i")).trim();
        if (!windowPattern.test(created)) throw new Error("Unexpected new window");
      }
      if (!listing) state = await list();
      json(res,200,{tabs:state.tabs,atLimit:state.tabs.length>=limit});
    } catch {
      json(res,503,{error:"unavailable"});
    } finally { busy=false; }
    return true;
  };
}
