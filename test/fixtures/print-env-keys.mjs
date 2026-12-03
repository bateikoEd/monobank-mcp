// F6 fixture. It prints only the sorted NAMES of its environment variables, never a value.
process.stdout.write(`${JSON.stringify(Object.keys(process.env).sort())}\n`);
