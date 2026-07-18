export interface Config {
  apiKey: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const apiKey = env.HEVY_API_KEY;
  if (!apiKey) {
    throw new Error(
      [
        "HEVY_API_KEY environment variable is not set.",
        "Get your API key at https://hevy.com/settings?developer (requires Hevy Pro),",
        'then add it to your MCP client config, e.g. "env": { "HEVY_API_KEY": "<your key>" }.',
      ].join("\n"),
    );
  }
  return { apiKey };
}
