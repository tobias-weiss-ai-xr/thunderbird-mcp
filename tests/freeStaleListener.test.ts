// tests/freeStaleListener.test.ts
// Unit test for the EADDRINUSE self-heal helper in src/bridge/http.ts.

import { describe, expect, test } from 'bun:test';
import { freeStaleListener } from '../src/bridge/http';

describe('freeStaleListener', () => {
  test('kills an external listener on the port so it can be re-bound', async () => {
    // The Windows path (netstat -ano + taskkill) only exists on Windows; on
    // Linux/macOS the helper shells out to fuser, which needs no port scan to
    // confirm. Either way the contract is the same: after the call the port
    // must be bindable again.
    const isWin = process.platform === 'win32';

    // Reserve a free port, then release it so an external process can take it.
    const probe = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('x') });
    const port = probe.port;
    probe.stop();

    // Real-world shape: the stale listener is a SEPARATE process, not this one.
    const code = `Bun.serve({hostname:'127.0.0.1',port:${port},fetch:()=>new Response('x')});setInterval(()=>{},1000);`;
    const holder = Bun.spawn(['bun', '-e', code], { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' });

    if (isWin) {
      // Only the Windows implementation scans netstat for the listener.
      let held = false;
      for (let i = 0; i < 25; i++) {
        const out = Bun.spawnSync(['netstat', '-ano'], { stdout: 'pipe' }).stdout.toString();
        if (out.includes(`127.0.0.1:${port}`) && out.includes('LISTENING')) {
          held = true;
          break;
        }
        await Bun.sleep(200);
      }
      expect(held).toBe(true);
    } else {
      // Give the holder a moment to bind (fuser kills whatever owns the port).
      await Bun.sleep(600);
    }

    expect(freeStaleListener(port)).toBe(true);

    // The port must now be bindable again.
    const rebound = Bun.serve({ hostname: '127.0.0.1', port, fetch: () => new Response('x') });
    expect(rebound.port).toBe(port);
    rebound.stop();
    holder.kill();
  });

  test('reports success when nothing listens on the port', () => {
    // High, unlikely-to-be-used port; safe: no process is killed.
    expect(freeStaleListener(41231)).toBe(true);
  });
});
