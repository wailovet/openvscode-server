import { ipcRenderer } from 'electron';

const portInput = document.getElementById('port') as HTMLInputElement;
const saveBtn = document.getElementById('save') as HTMLButtonElement;
const cancelBtn = document.getElementById('cancel') as HTMLButtonElement;
const statusEl = document.getElementById('status') as HTMLDivElement;

async function load() {
  const config = await ipcRenderer.invoke('config:load');
  portInput.value = String(config.port);
}

async function save() {
  const port = parseInt(portInput.value, 10);
  if (isNaN(port) || port < 1 || port > 65535) {
    statusEl.textContent = '端口号必须在 1-65535 之间';
    statusEl.style.color = '#f44747';
    return;
  }
  statusEl.textContent = '保存中...';
  statusEl.style.color = '#888';
  try {
    await ipcRenderer.invoke('config:save', { port });
    statusEl.textContent = '已保存。重启服务端后生效。';
    statusEl.style.color = '#4ec9b0';
  } catch {
    statusEl.textContent = '保存失败';
    statusEl.style.color = '#f44747';
  }
}

saveBtn.addEventListener('click', save);
cancelBtn.addEventListener('click', () => window.close());
document.addEventListener('DOMContentLoaded', load);
