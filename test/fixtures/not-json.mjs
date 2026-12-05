// Negative control: a server that pollutes stdout. assertStdoutIsJsonRpc must throw on this.
process.stdout.write('not json\n');
process.exit(0);
