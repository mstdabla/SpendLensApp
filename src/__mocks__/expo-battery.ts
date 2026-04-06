// Stub for expo-battery — used by tsx test scripts running in Node.js.
// The real module transitively imports react-native which Node cannot parse.
// BackgroundProcessor._setPowerStateOverride() bypasses these calls entirely
// during tests, so these stubs only need to satisfy the import shape.

export enum BatteryState {
  UNKNOWN  = 0,
  UNPLUGGED = 1,
  CHARGING  = 2,
  FULL      = 3,
}

export async function getBatteryLevelAsync(): Promise<number> {
  return 1.0; // 100% — safe fallback, never reached when mock override is set
}

export async function getBatteryStateAsync(): Promise<BatteryState> {
  return BatteryState.FULL;
}
