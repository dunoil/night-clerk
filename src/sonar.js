// Minimal SonarQube Cloud client. Public projects can be read without a
// token. A token, when the operator provides one, is read from the
// environment and never logged or written to the ledger.
const DEFAULT_HOST = "https://sonarcloud.io";

async function sonarGet(path, { host = DEFAULT_HOST, token = process.env.SONAR_TOKEN } = {}) {
  const headers = { accept: "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`${host}${path}`, { headers });
  if (!response.ok) {
    throw new Error(`SonarQube request failed with HTTP ${response.status} for ${path}`);
  }
  return response.json();
}

export async function fetchOpenIssues(projectKey, options = {}) {
  const query = new URLSearchParams({
    componentKeys: projectKey,
    resolved: "false",
    ps: "100",
  });
  const data = await sonarGet(`/api/issues/search?${query}`, options);
  return (data.issues ?? []).map((issue) => ({
    key: issue.key,
    rule: issue.rule,
    severity: issue.severity,
    type: issue.type,
    component: issue.component,
    line: issue.line ?? null,
    message: issue.message,
  }));
}

export async function fetchGateStatus(projectKey, options = {}) {
  if (!projectKey) return { status: "UNKNOWN", reason: "no SonarQube project key configured" };
  try {
    const query = new URLSearchParams({ projectKey });
    const data = await sonarGet(`/api/qualitygates/project_status?${query}`, options);
    const projectStatus = data.projectStatus ?? {};
    return {
      status: projectStatus.status ?? "UNKNOWN",
      conditions: (projectStatus.conditions ?? []).map((condition) => ({
        metric: condition.metricKey,
        status: condition.status,
        actual: condition.actualValue ?? null,
        threshold: condition.errorThreshold ?? null,
      })),
    };
  } catch (error) {
    return { status: "UNKNOWN", reason: error.message };
  }
}

export function fileFromComponent(component, projectKey) {
  const prefix = `${projectKey}:`;
  return component.startsWith(prefix) ? component.slice(prefix.length) : component;
}
