const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const readline = require('readline');

const PORT = process.env.PORT || 3000;

function checkLocalServer() {
  return new Promise((resolve) => {
    const req = http.get(
      { hostname: '127.0.0.1', port: PORT, path: '/health', timeout: 1200 },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      }
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function ensureGameServer() {
  const running = await checkLocalServer();
  if (running) {
    console.log(`✅ 检测到本地游戏服务已在运行 (http://localhost:${PORT})`);
    return;
  }
  console.log(`🚀 本地游戏服务未启动，正在自动拉起服务端 (端口 ${PORT})...`);
  require('./server.js');
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 150));
    if (await checkLocalServer()) {
      return;
    }
  }
  console.log('⚠️ 本地服务端启动较慢，继续尝试建立隧道...');
}

function ensureTempSshKey() {
  const keyPath = path.join(os.tmpdir(), 'dg_tunnel_ed25519');
  if (!fs.existsSync(keyPath)) {
    try {
      execFileSync('ssh-keygen', ['-t', 'ed25519', '-f', keyPath, '-N', '', '-q']);
    } catch (_e) {
      return null;
    }
  }
  return keyPath;
}

function askChoice(rl, question) {
  return new Promise((resolve) => {
    rl.question(question, (ans) => resolve((ans || '').trim()));
  });
}

function stripAnsi(str) {
  return str.replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '');
}

function copyToClipboard(text) {
  try {
    let cmd = null;
    let args = [];
    if (process.platform === 'win32') {
      cmd = 'clip';
    } else if (process.platform === 'darwin') {
      cmd = 'pbcopy';
    } else {
      return false;
    }
    const proc = spawn(cmd, args, { stdio: ['pipe', 'ignore', 'ignore'] });
    proc.on('error', () => {});
    proc.stdin.write(text);
    proc.stdin.end();
    return true;
  } catch (_e) {
    return false;
  }
}

function startSshTunnel(mode) {
  const keyPath = ensureTempSshKey();
  const keyArgs = keyPath ? ['-i', keyPath] : [];
  const nullHostsFile = process.platform === 'win32' ? 'NUL' : '/dev/null';

  let args;
  let urlRegex;

  if (mode === '2') {
    console.log('\n🌐 正在建立 [线路 2: Localhost.run] 免注册公网隧道，请稍候 3~6 秒...\n');
    args = [
      '-T',
      ...keyArgs,
      '-o', 'StrictHostKeyChecking=no',
      '-o', `UserKnownHostsFile=${nullHostsFile}`,
      '-o', 'ServerAliveInterval=30',
      '-R', `80:127.0.0.1:${PORT}`,
      'nokey@localhost.run'
    ];
    urlRegex = /https:\/\/[a-zA-Z0-9.-]+\.lhr\.life\b/;
  } else {
    console.log('\n🌐 正在建立 [线路 1: Pinggy] 免注册公网隧道 (443 端口低延迟)，请稍候 2~5 秒...\n');
    args = [
      '-p', '443',
      '-T',
      ...keyArgs,
      '-o', 'StrictHostKeyChecking=no',
      '-o', `UserKnownHostsFile=${nullHostsFile}`,
      '-o', 'ServerAliveInterval=30',
      `-R0:127.0.0.1:${PORT}`,
      'qr@a.pinggy.io'
    ];
    urlRegex = /https:\/\/[a-zA-Z0-9.-]+\.(?:pinggy-free\.link|free\.pinggy\.net|pinggy\.link)\b/;
  }

  const child = spawn('ssh', args, {
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let announced = false;
  let bufferText = '';

  const handleChunk = (buf) => {
    const clean = stripAnsi(buf.toString('utf8'));
    bufferText += clean;

    if (!announced) {
      const match = bufferText.match(urlRegex);
      if (match) {
        announced = true;
        const publicUrl = `${match[0]}/?room=8888`;
        const copied = copyToClipboard(publicUrl);
        console.log('============================================================');
        console.log('🎉 异地公网联机链接已生成！（免密码自动连通）');
        console.log('');
        console.log(`👉 发给异地朋友的链接:  ${publicUrl}`);
        console.log(`👉 你自己本机也可直接开: http://localhost:${PORT}/?room=8888`);
        console.log('');
        if (copied) {
          console.log('✅ 公网链接已自动复制到剪贴板，直接去微信/QQ 粘贴发给朋友吧！');
        }
        console.log('⚠️ 联机期间请保持本黑色窗口开启，关闭窗口即停止服务。');
        console.log('   (免费临时隧道单次有效期约 60 分钟，到期重开 tunnel.bat 即可)');
        console.log('============================================================\n');
      }
    }
  };

  child.stdout.on('data', handleChunk);
  child.stderr.on('data', handleChunk);

  child.on('error', (err) => {
    console.error('\n❌ 无法调用系统 ssh 命令:', err.message);
  });

  child.on('close', (code) => {
    console.log(`\n⚠️ 隧道连接已断开 (状态码: ${code})。如需继续联机，重新运行 tunnel.bat 即可。`);
  });
}

(async () => {
  console.log('============================================================');
  console.log('  🎨 你画我猜 · 一键开服 + 异地公网穿透启动器');
  console.log('============================================================\n');

  await ensureGameServer();

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  console.log('\n请选择免费免注册公网穿透线路：');
  console.log('  [1] Pinggy 隧道 (走 443 端口，低延迟不限速，推荐首选)');
  console.log('  [2] Localhost.run 隧道 (备用线路)\n');

  const choice = await askChoice(rl, '请输入序号 1 或 2 并回车 (直接按回车默认选 1): ');
  rl.close();

  startSshTunnel(choice === '2' ? '2' : '1');
})();
