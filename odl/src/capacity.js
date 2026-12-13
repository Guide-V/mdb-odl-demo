// The peak-night card subtracts two readings this process has already taken.
// It does not forecast a saving, and it stays quiet until both readings exist.

function reading(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function capacityFreed(onOracle, onOdl) {
  const oracle = reading(onOracle);
  const odl = reading(onOdl);
  const oracleOk = oracle != null;
  const odlOk = odl != null;
  if (!oracleOk || !odlOk) {
    return {
      ready: false,
      onOracle: oracleOk ? oracle : null,
      onOdl: odlOk ? odl : null,
      points: null,
    };
  }
  return {
    ready: true,
    onOracle: oracle,
    onOdl: odl,
    points: Math.round((oracle - odl) * 10) / 10,
  };
}
