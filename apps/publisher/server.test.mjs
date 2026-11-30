import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";

const TOKEN = "test-token";
const API_PORT = 14000;
const PROXY_PORT = 14001;
const BUILDER_PORT = 14002;

let root;
let publisher;
const statuses = new Map();

// The build id is "<project>.<anything>": it picks the project domain.
const builder = createServer(async (req, res) => {
  const url = new URL(req.url, "http://builder");
  let body = "";
  for await (const chunk of req) {
    body += chunk;
  }
  if (url.pathname === "/trpc/build.updatePublishStatus") {
    const { buildId, publishStatus } = JSON.parse(body);
    statuses.set(buildId, publishStatus);
    res.end("{}");
    return;
  }
  const { buildId } = JSON.parse(url.searchParams.get("input"));
  const projectDomain = buildId.split(".")[0];
  res.end(JSON.stringify({ result: { data: { projectDomain } } }));
});

const write = async (path, content) => {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), content);
};

const exists = (path) =>
  stat(join(root, path)).then(
    () => true,
    () => false
  );

const api = (path, body, token = TOKEN) =>
  fetch(`http://127.0.0.1:${API_PORT}${path}`, {
    method: "POST",
    headers: token === null ? {} : { Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });

// fetch() would normalize ".." and forbid a custom Host.
const visit = (host, path = "/") =>
  new Promise((resolve, reject) => {
    request(
      { host: "127.0.0.1", port: PROXY_PORT, path, headers: { host } },
      async (res) => {
        let body = "";
        try {
          for await (const chunk of res) {
            body += chunk;
          }
        } catch {
          // The server cut the response.
        }
        resolve({ status: res.statusCode, body });
      }
    )
      .on("error", reject)
      .end();
  });

const publish = async (buildId, renderMode = "ssg", target = {}) => {
  const response = await api("/publish", {
    buildId,
    builderOrigin: "http://builder",
    renderMode,
    host: "local",
    ...target,
  });
  assert.equal(response.status, 200);
};

const waitForStatus = async (buildId) => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (statuses.has(buildId)) {
      return statuses.get(buildId);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`No status for ${buildId}`);
};

const readCalls = async (domain) =>
  (await readFile(join(root, "calls"), "utf8"))
    .trim()
    .split("\n")
    .filter((line) => line.startsWith(`${domain} `))
    .map((line) => line.slice(domain.length + 1));

before(async () => {
  root = await mkdtemp(join(tmpdir(), "publisher-"));
  await mkdir(join(root, "publish"));
  const log = `echo "$(basename "$PWD") $1`;
  await write("bin/docker", "#!/bin/sh\nexit 1\n");
  // npx <registry flags> <package> <command>: the CLI
  await write(
    "bin/npx",
    `#!/bin/sh
case "$*" in
  *" sync "*) ${log.replace("$1", "sync start")}" >> ${root}/calls; sleep 0.5
    ${log.replace("$1", "sync end")}" >> ${root}/calls ;;
  *" build "*) cp ../../package.json package.json ;;
esac
`
  );
  await write(
    "bin/npm",
    `#!/bin/sh
if [ "$1" = install ]; then
  mkdir -p node_modules; ${log.replace("$1", "install")}" >> ${root}/calls
else
  mkdir -p dist/client; echo built > dist/client/index.html
fi
`
  );
  for (const name of ["docker", "npx", "npm"]) {
    await chmod(join(root, "bin", name), 0o755);
  }
  await write("package.json", `{"dependencies":{"react":"1"}}`);
  await write(
    "work/pages-site/state.json",
    `{"mode":"cloudflare","cfProjectName":"pages-site","publishDomain":"pages-site"}`
  );
  builder.listen(BUILDER_PORT);
  await once(builder, "listening");
  publisher = spawn(
    process.execPath,
    [join(import.meta.dirname, "server.mjs")],
    {
      env: {
        PATH: `${join(root, "bin")}:${process.env.PATH}`,
        PORT: API_PORT,
        PROXY_PORT,
        PUBLISH_DIR: join(root, "publish"),
        WORK_DIR: join(root, "work"),
        BUILDER_INTERNAL_URL: `http://127.0.0.1:${BUILDER_PORT}`,
        TRPC_SERVER_API_TOKEN: TOKEN,
        REGISTRY_URL: "registry.test",
      },
    }
  );
  for await (const chunk of publisher.stdout.iterator({
    destroyOnReturn: false,
  })) {
    if (String(chunk).includes(`listening on port ${API_PORT}`)) {
      break;
    }
  }
  publisher.stdout.resume();
  publisher.stderr.resume();
});

after(async () => {
  publisher?.kill();
  builder.close();
  await rm(root, { recursive: true, force: true });
});

test("serves only the files of the requested site", async () => {
  await write("publish/site/index.html", "home");
  await write("work/site/ssh_key", "secret");
  assert.equal((await visit("site")).body, "home");
  assert.equal((await visit("site", "/../../work/site/ssh_key")).status, 404);
  assert.equal((await visit("..", "/work/site/ssh_key")).status, 404);
});

test(
  "survives a file that cannot be opened",
  { skip: process.getuid() === 0 && "root can open every file" },
  async () => {
    await write("publish/site/locked.html", "locked");
    await chmod(join(root, "publish/site/locked.html"), 0);
    await visit("site", "/locked.html").catch(() => {});
    assert.equal((await visit("site")).status, 200);
  }
);

test("rejects changes without the service token", async () => {
  for (const path of ["/publish", "/unpublish", "/targets/ssh-setup"]) {
    assert.equal((await api(path, {}, null)).status, 401);
    assert.equal((await api(path, {}, "wrong")).status, 401);
  }
});

test("rejects a domain that is not a hostname", async () => {
  await write("publish/kept/index.html", "kept");
  assert.equal((await api("/unpublish", { domain: ".." })).status, 400);
  const target = {
    domain: "../publish",
    sshHost: "host",
    sshUser: "user",
    sshPath: "/www",
    sshPrivateKey: "key",
  };
  assert.equal((await api("/targets/ssh-setup", target)).status, 400);
  assert.equal(await exists("publish/kept/index.html"), true);
});

test("runs the publishes of a site one at a time", async () => {
  await Promise.all([publish("queued.1"), publish("queued.2")]);
  assert.equal(await waitForStatus("queued.1"), "PUBLISHED");
  assert.equal(await waitForStatus("queued.2"), "PUBLISHED");
  const syncs = (await readCalls("queued")).filter((call) =>
    call.startsWith("sync")
  );
  assert.deepEqual(syncs, ["sync start", "sync end", "sync start", "sync end"]);
  assert.equal((await visit("queued")).body, "built\n");
});

test("reinstalls only when a dependency changes", async () => {
  const countInstalls = async () =>
    (await readCalls("deps")).filter((call) => call === "install").length;
  await publish("deps.1");
  await waitForStatus("deps.1");
  await publish("deps.2");
  await waitForStatus("deps.2");
  assert.equal(await countInstalls(), 1);
  await write("package.json", `{"dependencies":{"react":"2"}}`);
  await publish("deps.3");
  await waitForStatus("deps.3");
  assert.equal(await countInstalls(), 2);
});

test("installs the vike version of the template", async () => {
  await write("package.json", `{"dependencies":{"vike":"0.4.267-commit-x"}}`);
  await publish("vike.1");
  assert.equal(await waitForStatus("vike.1"), "PUBLISHED");
  const pkg = JSON.parse(
    await readFile(join(root, "work/vike/package.json"), "utf8")
  );
  assert.equal(pkg.dependencies.vike, "0.4.267-commit-x");
});

test("keeps the site online when a switch to SSR fails", async () => {
  await publish("switched.1");
  assert.equal(await waitForStatus("switched.1"), "PUBLISHED");
  await publish("switched.2", "ssr");
  assert.equal(await waitForStatus("switched.2"), "FAILED");
  assert.equal((await visit("switched")).body, "built\n");
});

test("stops proxying an unpublished Cloudflare site", async () => {
  assert.equal((await api("/unpublish", { domain: "pages-site" })).status, 200);
  assert.equal((await visit("pages-site")).status, 404);
});

test("refuses a Coolify webhook on an internal host", async () => {
  for (const [index, host] of [
    "traefik",
    "traefik.",
    "[::1]",
    "[::ffff:10.0.0.1]",
    "127.0.0.1",
  ].entries()) {
    const buildId = `webhook.${index}`;
    await publish(buildId, "ssg", {
      host: "coolify",
      coolifyWebhookUrl: `https://${host}/deploy`,
    });
    assert.equal(await waitForStatus(buildId), "FAILED");
  }
  // Refused before the build.
  assert.deepEqual(await readCalls("webhook"), []);
});
