import { runAgent, tool } from "@future-agi/omega-core";
import { functionModel } from "@future-agi/omega-core/testing";

// Two Omega agents run the court. The Clerk claims one safe issue.
// The Bailiff reads the evidence and records the verdict. Both officers are
// deterministic by design: the facts come from SonarQube, tests, and the
// gate, and the only model that writes code is Tirion. When the operator
// sets GEMINI_API_KEY, the officers can run on Gemini Flash-Lite instead,
// with the same tools and the same deterministic verdict function behind
// them, so a model can explain a verdict but never invent one.

function deterministicOfficer(id, toolName, buildArguments, summarize) {
  return functionModel({
    id,
    respond: (request, { call }) => {
      if (call === 1) {
        return {
          content: "",
          toolCalls: [{ id: `${id}-1`, name: toolName, arguments: buildArguments(request) }],
        };
      }
      return { content: summarize(request) };
    },
  });
}

function lastUserText(request) {
  const messages = request.messages ?? [];
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role === "user" && typeof message.content === "string") return message.content;
  }
  return "{}";
}

export async function runClerk({ issues, claimedKeys, claimIssue }) {
  const claimTool = tool({
    name: "claim_issue",
    description: "Claim the first safe, unclaimed SonarQube issue for tonight.",
    inputSchema: { issueKey: "string" },
    execute: async ({ issueKey }) => claimIssue(issueKey),
  });
  const useGemini = Boolean(process.env.GEMINI_API_KEY);
  const provider = deterministicOfficer(
    "night-clerk-officer",
    "claim_issue",
    (request) => ({ issueKey: JSON.parse(lastUserText(request)).issueKey }),
    () => "Claim recorded in the proof ledger.",
  );
  const result = await runAgent(
    {
      name: "Night Clerk",
      instructions:
        "You are the Night Clerk. Call claim_issue exactly once with the issue key you are given, then confirm the claim in one sentence. Never claim an issue you were not given.",
      model: useGemini ? "google:gemini-3.5-flash-lite" : provider.id,
      tools: [claimTool],
    },
    JSON.stringify({ issueKey: issues[0]?.key ?? null, alreadyClaimed: [...claimedKeys] }),
    useGemini ? {} : { providers: [provider] },
  );
  return result;
}

export async function runBailiff({ evidence, recordVerdict }) {
  const verdictTool = tool({
    name: "record_verdict",
    description: "Record the deterministic verdict and its reasons in the proof ledger.",
    inputSchema: { verdict: "string" },
    execute: async ({ verdict }) => recordVerdict(verdict),
  });
  const useGemini = Boolean(process.env.GEMINI_API_KEY);
  const provider = deterministicOfficer(
    "night-bailiff-officer",
    "record_verdict",
    (request) => ({ verdict: JSON.parse(lastUserText(request)).verdict }),
    () => "Verdict recorded in the proof ledger.",
  );
  const result = await runAgent(
    {
      name: "Night Bailiff",
      instructions:
        "You are the Night Bailiff. Call record_verdict exactly once with the verdict you are given, then state the verdict and its reasons in one sentence. The verdict comes from tests, diff scope, and the quality gate. Never change it.",
      model: useGemini ? "google:gemini-3.5-flash-lite" : provider.id,
      tools: [verdictTool],
    },
    JSON.stringify(evidence),
    useGemini ? {} : { providers: [provider] },
  );
  return result;
}
