#!/usr/bin/env bun
// run-all-tests.ts
// Run all tests with proper server setup
//
// Starts the MCP server + extension simulator, waits until each is actually
// ready (polling /health), then runs the full `bun test` suite against them.

import { spawn } from 'child_process';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Poll /health until the predicate is true or the deadline passes. */
async function waitForHealth(predicate: (health: any) => boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const health = await (await fetch('http://localhost:8642/health')).json();
      if (predicate(health)) return true;
    } catch {
      // server not listening yet
    }
    await sleep(250);
  }
  return false;
}

console.log('=== Running Full Test Suite ===\n');

// Start MCP server with HTTP bridge
console.log('1. Starting MCP server with HTTP bridge...');
const mcpServer = spawn('bun', ['run', 'src/index.ts'], {
  env: { ...process.env, ENABLE_HTTP_SERVER: 'true' },
  stdio: 'pipe'
});

if (!(await waitForHealth((h) => h.status === 'ok', 10000))) {
  console.error('❌ MCP server failed to start (no /health response within 10s)');
  mcpServer.kill();
  process.exit(1);
}
console.log('✅ MCP server running on port 8642');

// Start extension simulator
console.log('\n2. Starting extension simulator...');
const extension = spawn('bun', ['run', 'scripts/simulate-extension.ts'], {
  stdio: 'pipe'
});

if (!(await waitForHealth((h) => h.thunderbirdConnected, 10000))) {
  console.error('❌ Extension failed to connect');
  mcpServer.kill();
  extension.kill();
  process.exit(1);
}
console.log('✅ Extension connected to MCP server');

// Run all tests
console.log('\n3. Running all tests...\n');

try {
  const testProcess = spawn('bun', ['test'], {
    stdio: 'inherit'
  });

  await new Promise((resolve, reject) => {
    testProcess.on('close', resolve);
    testProcess.on('error', reject);
  });
  console.log('\n✅ All tests completed');
} catch (error) {
  console.error('\n❌ Tests failed:', error);
  process.exit(1);
}

// Cleanup
console.log('\n4. Cleaning up...');
mcpServer.kill();
extension.kill();
console.log('✅ Cleanup complete');
