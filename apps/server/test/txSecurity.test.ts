import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { parseTransaction } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

import { buildApp } from '../src/app.js';
import { validateRpcPayload } from '../src/evm/rpcForward.js';
import {
  broadcastEvmTransaction,
  TxBroadcastError
} from '../src/evm/txBroadcast.js';
import {
  installFetchMock,
  jsonResponse,
  restoreFetchMock
} from './mockUpstreams.js';

const ENV_KEYS = [
  'NODE_ENV',
  'SERVER_RPC_URL',
  'SERVER_SESSION_STORE',
  'SERVER_SESSION_FILE',
  'SERVER_TX_RATE_LIMIT_PER_MINUTE',
  'SESSION_SECRET'
] as const;

const TX_HASH = `0x${'ab'.repeat(32)}`;
let app: FastifyInstance;
let savedEnv: Record<string, string | undefined> = {};

async function signedTransaction(
  chainId = 1,
  privateKey = generatePrivateKey()
) {
  const account = privateKeyToAccount(privateKey);
  const serializedTransaction = await account.signTransaction({
    chainId,
    to: '0x0000000000000000000000000000000000000002',
    value: 1n,
    nonce: 0,
    gas: 21_000n,
    maxFeePerGas: 2_000_000_000n,
    maxPriorityFeePerGas: 1_000_000_000n
  });
  return { account, serializedTransaction };
}

async function createBearerToken(
  account: ReturnType<typeof privateKeyToAccount>
): Promise<string> {
  const challengeRes = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/challenge',
    payload: { address: account.address, chainId: 1 }
  });
  assert.equal(challengeRes.statusCode, 200);
  const challenge = challengeRes.json() as {
    challengeId: string;
    message: string;
  };
  const signature = await account.signMessage({ message: challenge.message });
  const verifyRes = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/verify',
    payload: {
      challengeId: challenge.challengeId,
      address: account.address,
      signature
    }
  });
  assert.equal(verifyRes.statusCode, 200);
  const body = verifyRes.json() as { sessionToken?: string };
  assert.ok(body.sessionToken);
  return body.sessionToken;
}

function rpcRequest(method: string, params: unknown[] = []) {
  return { jsonrpc: '2.0', id: 1, method, params };
}

async function assertTxError(
  promise: Promise<unknown>,
  message: string,
  statusCode: number
): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof TxBroadcastError);
    assert.equal(error.message, message);
    assert.equal(error.statusCode, statusCode);
    return true;
  });
}

before(async () => {
  process.env.NODE_ENV = 'test';
  delete process.env.SERVER_SESSION_STORE;
  delete process.env.SERVER_SESSION_FILE;
  delete process.env.SESSION_SECRET;
  app = await buildApp({ logger: false, enableSwagger: false });
});

after(async () => {
  await app.close();
});

beforeEach(() => {
  savedEnv = {};
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
  }
  process.env.SERVER_RPC_URL = 'https://rpc.test';
  process.env.SERVER_TX_RATE_LIMIT_PER_MINUTE = '100';
  installFetchMock(() => {
    throw new Error('fetch_not_mocked');
  });
});

afterEach(() => {
  restoreFetchMock();
  for (const key of ENV_KEYS) {
    const value = savedEnv[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
});

test('RPC 白名单允许只读请求，拒绝单笔与批量广播', () => {
  assert.doesNotThrow(() => validateRpcPayload(rpcRequest('eth_chainId')));
  assert.doesNotThrow(() =>
    validateRpcPayload([
      rpcRequest('eth_getBalance', [
        '0x0000000000000000000000000000000000000001',
        'latest'
      ])
    ])
  );
  assert.throws(
    () => validateRpcPayload(rpcRequest('eth_sendRawTransaction', ['0x00'])),
    /method_not_allowed:eth_sendRawTransaction/
  );
  assert.throws(
    () =>
      validateRpcPayload([
        rpcRequest('eth_chainId'),
        rpcRequest('eth_sendRawTransaction', ['0x00'])
      ]),
    /method_not_allowed:eth_sendRawTransaction/
  );
});

test('RPC 白名单校验信封与批量上限', () => {
  assert.throws(() => validateRpcPayload([]), /empty_batch/);
  assert.throws(
    () =>
      validateRpcPayload(
        Array.from({ length: 11 }, () => rpcRequest('eth_chainId'))
      ),
    /batch_max_10/
  );
  assert.throws(
    () => validateRpcPayload({ ...rpcRequest('eth_chainId'), jsonrpc: '1.0' }),
    /jsonrpc_must_be_2.0/
  );
  assert.throws(
    () =>
      validateRpcPayload({ ...rpcRequest('eth_chainId'), params: 'latest' }),
    /params_must_be_array_or_object/
  );
});

test('广播拒绝无 chainId 的无效 raw tx，且不请求 RPC', async () => {
  let fetchCount = 0;
  installFetchMock(() => {
    fetchCount += 1;
    return jsonResponse({});
  });

  await assertTxError(
    broadcastEvmTransaction({ chainId: 1, signedTransaction: '0x00' }),
    'invalid_signed_transaction',
    400
  );
  assert.equal(fetchCount, 0);
});

test('广播拒绝 raw tx 与请求 chainId 不一致，且不请求 RPC', async () => {
  const { account, serializedTransaction } = await signedTransaction(10);
  let fetchCount = 0;
  installFetchMock(() => {
    fetchCount += 1;
    return jsonResponse({});
  });

  await assertTxError(
    broadcastEvmTransaction({
      chainId: 1,
      signedTransaction: serializedTransaction,
      from: account.address
    }),
    'tx_chain_mismatch',
    400
  );
  assert.equal(fetchCount, 0);
});

test('广播拒绝签名者与会话地址不一致，且不请求 RPC', async () => {
  const { serializedTransaction } = await signedTransaction();
  let fetchCount = 0;
  installFetchMock(() => {
    fetchCount += 1;
    return jsonResponse({});
  });

  await assertTxError(
    broadcastEvmTransaction({
      chainId: 1,
      signedTransaction: serializedTransaction,
      from: '0x0000000000000000000000000000000000000001'
    }),
    'tx_sender_mismatch',
    403
  );
  assert.equal(fetchCount, 0);
});

test('广播拒绝 RPC 链不一致，且不提交 raw tx', async () => {
  const { account, serializedTransaction } = await signedTransaction();
  const methods: string[] = [];
  installFetchMock((_url, init) => {
    const request = JSON.parse(String(init.body)) as { method: string };
    methods.push(request.method);
    return jsonResponse({ jsonrpc: '2.0', id: 1, result: '0xa' });
  });

  await assertTxError(
    broadcastEvmTransaction({
      chainId: 1,
      signedTransaction: serializedTransaction,
      from: account.address
    }),
    'rpc_chain_mismatch',
    503
  );
  assert.deepEqual(methods, ['eth_chainId']);
});

test('广播依次校验签名者、RPC 链并提交原 raw tx', async () => {
  const { account, serializedTransaction } = await signedTransaction();
  const requests: Array<{ method: string; params?: unknown[] }> = [];
  installFetchMock((url, init) => {
    assert.equal(url, 'https://rpc.test');
    const request = JSON.parse(String(init.body)) as {
      id: number;
      method: string;
      params?: unknown[];
    };
    requests.push(request);
    return jsonResponse({
      jsonrpc: '2.0',
      id: request.id,
      result: request.method === 'eth_chainId' ? '0x1' : TX_HASH
    });
  });

  const result = await broadcastEvmTransaction({
    chainId: 1,
    signedTransaction: serializedTransaction,
    from: account.address
  });
  assert.deepEqual(result, { hash: TX_HASH });
  const parsed = parseTransaction(serializedTransaction);
  assert.equal(parsed.type, 'eip1559');
  assert.equal(parsed.chainId, 1);
  assert.deepEqual(
    requests.map((request) => request.method),
    ['eth_chainId', 'eth_sendRawTransaction']
  );
  assert.deepEqual(requests[1]?.params, [serializedTransaction]);
});

test('广播把上游业务拒绝映射为 422，且不泄漏完整响应', async () => {
  const { account, serializedTransaction } = await signedTransaction();
  installFetchMock((_url, init) => {
    const request = JSON.parse(String(init.body)) as {
      id: number;
      method: string;
    };
    if (request.method === 'eth_chainId') {
      return jsonResponse({ jsonrpc: '2.0', id: request.id, result: '0x1' });
    }
    return jsonResponse({
      jsonrpc: '2.0',
      id: request.id,
      error: { code: -32000, message: 'nonce too low' }
    });
  });

  await assert.rejects(
    broadcastEvmTransaction({
      chainId: 1,
      signedTransaction: serializedTransaction,
      from: account.address
    }),
    (error: unknown) => {
      assert.ok(error instanceof TxBroadcastError);
      assert.equal(error.message, 'broadcast_rejected');
      assert.equal(error.statusCode, 422);
      assert.equal(error.detail, 'nonce too low');
      return true;
    }
  );
});

test('通用 RPC 路由拒绝匿名广播且不消耗上游', async () => {
  let fetchCount = 0;
  installFetchMock(() => {
    fetchCount += 1;
    return jsonResponse({});
  });

  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/evm/rpc',
    payload: rpcRequest('eth_sendRawTransaction', ['0x00'])
  });
  assert.equal(res.statusCode, 400);
  assert.equal(res.json().error, 'method_not_allowed:eth_sendRawTransaction');
  assert.equal(fetchCount, 0);
});

test('广播路由按会话地址与来源 IP 双维度限流', async () => {
  delete process.env.SERVER_RPC_URL;
  process.env.SERVER_TX_RATE_LIMIT_PER_MINUTE = '2';
  const first = privateKeyToAccount(generatePrivateKey());
  const second = privateKeyToAccount(generatePrivateKey());
  const [firstToken, secondToken] = await Promise.all([
    createBearerToken(first),
    createBearerToken(second)
  ]);
  const payload = {
    chainId: 1,
    signedTransaction: (await signedTransaction(1)).serializedTransaction
  };
  const post = (token: string, remoteAddress: string) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/tx/broadcast',
      headers: { authorization: `Bearer ${token}` },
      remoteAddress,
      payload
    });

  const one = await post(firstToken, '203.0.113.20');
  const two = await post(firstToken, '203.0.113.20');
  const sameDimension = await post(firstToken, '203.0.113.20');
  const sameIpNewSession = await post(secondToken, '203.0.113.20');
  const sameSessionNewIp = await post(firstToken, '203.0.113.21');

  assert.equal(one.statusCode, 503);
  assert.equal(two.statusCode, 503);
  assert.equal(two.headers['x-ratelimit-limit'], '2');
  assert.equal(two.headers['x-ratelimit-remaining'], '0');
  for (const response of [sameDimension, sameIpNewSession, sameSessionNewIp]) {
    assert.equal(response.statusCode, 429);
    assert.equal(response.json().error, 'rate_limited');
    assert.ok(Number(response.headers['retry-after']) >= 1);
  }
});
