import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fmt from '../js/format.js';

test('a loss too small to show reads as zero, with no minus sign', () => {
  assert.deepEqual([fmt.money(-0.4), fmt.moneyCents(-0.004), fmt.percent2(-0.00004), fmt.ratio(-0.004), fmt.moneyCompact(-0.3)],
    ['$0', '$0.00', '0.00%', '0.00', '$0']);
  assert.deepEqual([fmt.money(-0.6), fmt.moneyCents(-0.01), fmt.percent2(-0.0001), fmt.ratio(-0.01), fmt.moneyCompact(-1200)],
    ['-$1', '-$0.01', '-0.01%', '-0.01', '-$1.2K']);
});
