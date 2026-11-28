import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { decodeFunctionData, encodeFunctionResult, getAddress } from 'viem';

import {
  evmBalanceBatchReaderAbi,
  getBalanceReaderAddressForChain,
  hasAnyBalanceReaderAddress,
  runEvmBalanceReaderQuery
} from '../src/evm/balanceReaderQuery.js';
import {
  buildBatchSendErc20TransferFrom,
  buildBatchSendEth,
  evmBatchSenderAbi
} from '../src/evm/batchSenderBuild.js';
import {
  installFetchMock,
  jsonResponse,
  restoreFetchMock
} from './mockUpstreams.js';

const ENV_KEYS = [
  'SERVER_RPC_URL',
  'EVM_BALANCE_READER_ADDRESSES_JSON',
  'EVM_BATCH_SENDER_ADDRESSES_JSON'
] as const;

const READER = '0x0000000000000000000000000000000000000010';
const SENDER = '0x0000000000000000000000000000000000000020';
const TOKEN = '0x0000000000000000000000000000000000000030';
const ACCOUNT_1 = '0x0000000000000000000000000000000000000001';
const ACCOUNT_2 = '0x0000000000000000000000000000000000000002';
let savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  savedEnv = {};
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
  }
  process.env.SERVER_RPC_URL = 'https://rpc.test';
  process.env.EVM_BALANCE_READER_ADDRESSES_JSON = JSON.stringify({ 1: READER });
  process.env.EVM_BATCH_SENDER_ADDRESSES_JSON = JSON.stringify({ 1: SENDER });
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

test('batchSendEth 编码收款人与金额，value 为金额总和', () => {
  const result = buildBatchSendEth({
    chainId: 1,
    recipients: [ACCOUNT_1, ACCOUNT_2],
    amountsWei: ['1', '2']
  });
  const decoded = decodeFunctionData({
    abi: evmBatchSenderAbi,
    data: result.data
  });

  assert.equal(result.to, getAddress(SENDER));
  assert.equal(result.valueWei, '3');
  assert.equal(decoded.functionName, 'batchSendEth');
  assert.deepEqual(decoded.args, [
    [getAddress(ACCOUNT_1), getAddress(ACCOUNT_2)],
    [1n, 2n]
  ]);
});

test('batchSendErc20TransferFrom 编码 token 且不携带 ETH value', () => {
  const result = buildBatchSendErc20TransferFrom({
    chainId: 1,
    tokenAddress: TOKEN,
    recipients: [ACCOUNT_1],
    amounts: ['1000000']
  });
  const decoded = decodeFunctionData({
    abi: evmBatchSenderAbi,
    data: result.data
  });

  assert.equal(result.valueWei, '0');
  assert.equal(decoded.functionName, 'batchSendErc20TransferFrom');
  assert.deepEqual(decoded.args, [
    getAddress(TOKEN),
    [getAddress(ACCOUNT_1)],
    [1_000_000n]
  ]);
});

test('batch sender 拒绝长度不一致、非法地址与非法金额', () => {
  assert.throws(
    () =>
      buildBatchSendEth({
        chainId: 1,
        recipients: [ACCOUNT_1],
        amountsWei: []
      }),
    /length_mismatch/
  );
  assert.throws(
    () =>
      buildBatchSendEth({
        chainId: 1,
        recipients: ['0x1234'],
        amountsWei: ['1']
      }),
    /invalid_recipient/
  );
  assert.throws(
    () =>
      buildBatchSendErc20TransferFrom({
        chainId: 1,
        tokenAddress: TOKEN,
        recipients: [ACCOUNT_1],
        amounts: ['-1']
      }),
    /invalid_amount/
  );
});

test('BalanceBatchReader 校验 ABI 参数并按账户 × token 顺序映射结果', async () => {
  installFetchMock((url, init) => {
    assert.equal(new URL(url).origin, 'https://rpc.test');
    const request = JSON.parse(String(init.body)) as {
      id: number;
      method: string;
      params: [{ to: string; data: `0x${string}` }, string];
    };
    assert.equal(request.method, 'eth_call');
    assert.equal(request.params[0].to, getAddress(READER));
    assert.equal(request.params[1], 'latest');

    const decoded = decodeFunctionData({
      abi: evmBalanceBatchReaderAbi,
      data: request.params[0].data
    });
    assert.equal(decoded.functionName, 'getBalances');
    assert.deepEqual(decoded.args, [
      [getAddress(ACCOUNT_1), getAddress(ACCOUNT_2)],
      [getAddress(TOKEN)]
    ]);

    return jsonResponse({
      jsonrpc: '2.0',
      id: request.id,
      result: encodeFunctionResult({
        abi: evmBalanceBatchReaderAbi,
        functionName: 'getBalances',
        result: [
          [11n, 22n],
          [100n, 200n],
          [true, false]
        ]
      })
    });
  });

  const result = await runEvmBalanceReaderQuery({
    chainId: 1,
    addresses: [ACCOUNT_1, ACCOUNT_2],
    tokenAddresses: [TOKEN]
  });
  assert.deepEqual(result.native, [
    { address: getAddress(ACCOUNT_1), balanceWei: '11' },
    { address: getAddress(ACCOUNT_2), balanceWei: '22' }
  ]);
  assert.deepEqual(result.tokens, [
    {
      address: getAddress(ACCOUNT_1),
      tokenAddress: getAddress(TOKEN),
      balanceRaw: '100',
      ok: true
    },
    {
      address: getAddress(ACCOUNT_2),
      tokenAddress: getAddress(TOKEN),
      balanceRaw: '200',
      ok: false
    }
  ]);
});

test('BalanceBatchReader 保留显式 false，并对缺失结果使用保守默认值', async () => {
  installFetchMock((_url, init) => {
    const request = JSON.parse(String(init.body)) as { id: number };
    return jsonResponse({
      jsonrpc: '2.0',
      id: request.id,
      result: encodeFunctionResult({
        abi: evmBalanceBatchReaderAbi,
        functionName: 'getBalances',
        result: [[], [], []]
      })
    });
  });

  const result = await runEvmBalanceReaderQuery({
    chainId: 1,
    addresses: [ACCOUNT_1],
    tokenAddresses: [TOKEN]
  });
  assert.equal(result.native[0]?.balanceWei, '0');
  assert.deepEqual(result.tokens[0], {
    address: getAddress(ACCOUNT_1),
    tokenAddress: getAddress(TOKEN),
    balanceRaw: '0',
    ok: false
  });
});

test('reader 配置仅接受合法地址，非法账户在请求 RPC 前被拒绝', async () => {
  assert.equal(hasAnyBalanceReaderAddress(), true);
  assert.equal(getBalanceReaderAddressForChain(1), getAddress(READER));
  assert.equal(getBalanceReaderAddressForChain(10), undefined);
  process.env.EVM_BALANCE_READER_ADDRESSES_JSON = '{"1":"not-an-address"}';
  assert.equal(hasAnyBalanceReaderAddress(), false);
  process.env.EVM_BALANCE_READER_ADDRESSES_JSON = JSON.stringify({ 1: READER });

  let fetchCount = 0;
  installFetchMock(() => {
    fetchCount += 1;
    return jsonResponse({});
  });
  await assert.rejects(
    runEvmBalanceReaderQuery({
      chainId: 1,
      addresses: ['0x1234'],
      tokenAddresses: []
    }),
    /invalid_address/
  );
  assert.equal(fetchCount, 0);
});
