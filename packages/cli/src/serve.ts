import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

import { Command } from 'commander';

import { CliError } from './errors.js';

interface ServeOptions {
  readonly port?: string;
  readonly open: boolean;
}

/**
 * `siqraft serve [file.siq] [--port N] [--no-open]`: starts the local server,
 * prints the tokenized URL and keeps running until Ctrl+C.
 */
export function createServeCommand(): Command {
  return new Command('serve')
    .description('start the local server and open the web UI')
    .argument('[file]', 'package to open on startup')
    .option('--port <port>', 'TCP port on 127.0.0.1 (0 picks a free port)', '0')
    .option('--no-open', 'do not open the system browser')
    .action(async (file: string | undefined, options: ServeOptions) => {
      const port = parsePort(options.port);
      // Loaded on demand: @siqraft/server pulls in ws and the ACP SDK, which
      // would otherwise slow down every other CLI invocation.
      const { createServer, defaultDataDir, MemorySecretStore } = await import('@siqraft/server');
      // `serve` has no OS keyring: keys live only in this process. The
      // environment seeds the store for headless runs.
      const secrets = new MemorySecretStore({
        ...(process.env['SIQRAFT_OPENCODE_API_KEY'] === undefined
          ? {}
          : { opencodeApiKey: process.env['SIQRAFT_OPENCODE_API_KEY'] }),
        ...(process.env['SIQRAFT_PROVIDER_KEY'] === undefined
          ? {}
          : { providerApiKey: process.env['SIQRAFT_PROVIDER_KEY'] }),
      });
      const running = await createServer({
        dataDir: defaultDataDir(),
        port,
        secrets,
        ...(process.env['SIQRAFT_OPENCODE_BIN'] === undefined
          ? {}
          : { opencodeBinaryPath: process.env['SIQRAFT_OPENCODE_BIN'] }),
        ...(process.env['SIQRAFT_OPENCODE_LOCK'] === undefined
          ? {}
          : { opencodeLockPath: process.env['SIQRAFT_OPENCODE_LOCK'] }),
        ...(file === undefined ? {} : { openPath: resolve(file) }),
      });

      process.stdout.write(`Siqraft is running at ${running.url}\n`);
      process.stdout.write('Press Ctrl+C to stop the server.\n');
      if (options.open) {
        openBrowser(running.url);
      }

      await waitForSignal();
      await running.close();
      process.exitCode = 0;
    });
}

function parsePort(value: string | undefined): number {
  if (value === undefined) {
    return 0;
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new CliError('args.port', `Invalid port: ${value}`, 2);
  }
  return port;
}

function waitForSignal(): Promise<void> {
  return new Promise((resolveSignal) => {
    const stop = (): void => {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
      resolveSignal();
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
}

/** Opens the URL with the platform opener; failures are not fatal. */
function openBrowser(url: string): void {
  const command =
    process.platform === 'darwin'
      ? { file: 'open', args: [url] }
      : process.platform === 'win32'
        ? { file: 'cmd.exe', args: ['/c', 'start', '', url] }
        : { file: 'xdg-open', args: [url] };

  try {
    const child = spawn(command.file, command.args, {
      detached: true,
      stdio: 'ignore',
    });
    child.on('error', () => {});
    child.unref();
  } catch {
    // A missing opener must not prevent the server from running.
  }
}
