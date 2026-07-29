type LogLevel = "debug" | "info" | "warn" | "error";
type LogContext = Record<string, unknown>;

const sensitiveKeyPattern =
  /(token|secret|password|authorization|cookie|credential|private|cin|passport|ice|phone|email|address|document|note)/i;

export function redactObject(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redactObject(item));
  }

  if (!value || typeof value !== "object") {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, item]) => [
      key,
      sensitiveKeyPattern.test(key) ? "[REDACTED]" : redactObject(item),
    ]),
  );
}

export function createLogger(service: string, level: LogLevel = "info") {
  const write = (severity: LogLevel, message: string, context: LogContext = {}) => {
    const redactedContext = redactObject(context) as Record<string, unknown>;
    const entry = {
      timestamp: new Date().toISOString(),
      severity,
      service,
      message,
      ...redactedContext,
    };

    const line = JSON.stringify(entry);
    if (severity === "error") {
      console.error(line);
    } else {
      console.log(line);
    }
  };

  return {
    level,
    debug: (message: string, context?: LogContext) => write("debug", message, context),
    info: (message: string, context?: LogContext) => write("info", message, context),
    warn: (message: string, context?: LogContext) => write("warn", message, context),
    error: (message: string, context?: LogContext) => write("error", message, context),
  };
}
