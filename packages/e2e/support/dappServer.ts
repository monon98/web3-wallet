import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * 扩展 E2E 的本地 DApp 测试页。
 *
 * 只监听 `127.0.0.1`：扩展内容脚本的白名单包含 `http://127.0.0.1/*`（端口不影响 match pattern）。
 * 页面提供 `connect` / `sign` / `signTransaction` 按钮，并把 EIP-1193 结果写入 `#output`，便于 Playwright 断言。
 * 不访问真实链；`personal_sign` 与 `eth_signTransaction` 都由扩展本地审批、本地签名完成。
 */

/** 页面发起 `eth_signTransaction` 时使用的交易字段（十六进制数量）。 */
export type DappTransaction = {
  from: string;
  to: string;
  value?: string;
  gas?: string;
  gasPrice?: string;
  nonce?: string;
  chainId?: string;
};

export type DappServerOptions = {
  /** `personal_sign` 待签消息。 */
  message: string;
  /** `eth_signTransaction` 交易对象；只签名，不广播。 */
  transaction: DappTransaction;
};

export type DappServer = {
  origin: string;
  close: () => Promise<void>;
};

function buildHtml({ message, transaction }: DappServerOptions): string {
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <title>E2E DApp</title>
  </head>
  <body>
    <button id="connect" type="button">connect</button>
    <button id="sign" type="button">sign</button>
    <button id="signTransaction" type="button">signTransaction</button>
    <pre id="output">idle</pre>
    <script>
      const message = ${JSON.stringify(message)};
      const transaction = ${JSON.stringify(transaction)};
      const write = (value) => {
        document.getElementById('output').textContent = JSON.stringify(value);
      };
      const fail = (method, error) => {
        write({
          ok: false,
          method,
          error: {
            code: error && typeof error.code !== 'undefined' ? error.code : null,
            message: error && error.message ? error.message : String(error)
          }
        });
      };
      document.getElementById('connect').addEventListener('click', async () => {
        try {
          const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
          write({ ok: true, method: 'connect', accounts });
        } catch (error) {
          fail('connect', error);
        }
      });
      document.getElementById('sign').addEventListener('click', async () => {
        try {
          const accounts = await window.ethereum.request({ method: 'eth_accounts' });
          const signature = await window.ethereum.request({
            method: 'personal_sign',
            params: [message, accounts[0]]
          });
          write({ ok: true, method: 'sign', signature });
        } catch (error) {
          fail('sign', error);
        }
      });
      document.getElementById('signTransaction').addEventListener('click', async () => {
        try {
          const signedTransaction = await window.ethereum.request({
            method: 'eth_signTransaction',
            params: [transaction]
          });
          write({ ok: true, method: 'signTransaction', signedTransaction });
        } catch (error) {
          fail('signTransaction', error);
        }
      });
    </script>
  </body>
</html>`;
}

export async function startDappServer(
  options: DappServerOptions
): Promise<DappServer> {
  const html = buildHtml(options);
  const server = createServer((request, response) => {
    if (request.url !== '/') {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      'cache-control': 'no-store',
      'content-type': 'text/html; charset=utf-8'
    });
    response.end(html);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        // Chromium 会保持 keep-alive 连接；不主动断开会让 close() 一直等待。
        server.closeAllConnections();
      })
  };
}
