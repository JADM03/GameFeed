interface CliArgs {
  data: string;
  limit?: number;
}

// Returns null when the arguments are invalid (caller prints usage).
export function parseArgs(argv: string[]): CliArgs | null {
  let data: string | undefined;
  let limit: number | undefined;
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag !== '--data' && flag !== '--limit') return null;
    const value = argv[++i];
    if (value === undefined || value.startsWith('--')) return null;
    if (flag === '--data') data = value;
    else {
      limit = Number(value);
      if (!Number.isInteger(limit) || limit < 1) return null;
    }
  }
  return data ? { data, limit } : null;
}
