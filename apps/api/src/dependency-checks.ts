import net from "node:net";

export type DependencyCheck = {
  name: "database" | "redis";
  status: "ok" | "missing_configuration" | "unavailable";
};

export async function checkTcpDependency(
  name: DependencyCheck["name"],
  url: string | undefined,
): Promise<DependencyCheck> {
  if (!url) {
    return { name, status: "missing_configuration" };
  }

  const parsed = new URL(url);
  const port = Number(parsed.port || defaultPort(parsed.protocol));
  const reachable = await canOpenTcpConnection(parsed.hostname, port, 250);

  return { name, status: reachable ? "ok" : "unavailable" };
}

function defaultPort(protocol: string): number {
  if (protocol === "postgresql:" || protocol === "postgres:") {
    return 5432;
  }

  if (protocol === "redis:") {
    return 6379;
  }

  return 443;
}

function canOpenTcpConnection(host: string, port: number, timeoutMs: number) {
  return new Promise<boolean>((resolve) => {
    const socket = net.createConnection({ host, port });
    const done = (reachable: boolean) => {
      socket.destroy();
      resolve(reachable);
    };

    socket.setTimeout(timeoutMs);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}
