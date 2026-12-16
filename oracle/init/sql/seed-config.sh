# Sourced before the first DDL and again before passing values to SQL*Plus.
SEED_ACCOUNTS="${SEED_ACCOUNTS:-20000}"
SEED_PROFILE="${SEED_PROFILE:-laptop}"

if ! [[ "$SEED_ACCOUNTS" =~ ^[1-9][0-9]{1,6}$ ]] || (( SEED_ACCOUNTS < 20 || SEED_ACCOUNTS > 1000000 )); then
  echo "telco-odl: SEED_ACCOUNTS must be an integer from 20 to 1000000" >&2
  return 1
fi
if [[ "$SEED_PROFILE" != laptop && "$SEED_PROFILE" != mixed ]]; then
  echo "telco-odl: SEED_PROFILE must be laptop or mixed" >&2
  return 1
fi
