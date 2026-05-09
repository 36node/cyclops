#!/usr/bin/env bash
set -euo pipefail

OUT_DIR="${1:-.secrets/password-rsa}"
PRIVATE_KEY_PATH="$OUT_DIR/password_rsa_private_key.pem"
PUBLIC_KEY_PATH="$OUT_DIR/password_rsa_public_key.pem"

if ! command -v openssl >/dev/null 2>&1; then
  echo "openssl is required to generate password RSA keys." >&2
  exit 1
fi

mkdir -p "$OUT_DIR"
umask 077

if [ -f "$PRIVATE_KEY_PATH" ] && [ -f "$PUBLIC_KEY_PATH" ]; then
  printf "\nPassword RSA key pair already exists:\n"
  printf "  private: %s\n" "$PRIVATE_KEY_PATH"
  printf "  public:  %s\n" "$PUBLIC_KEY_PATH"
  exit 0
fi

if [ -f "$PRIVATE_KEY_PATH" ] || [ -f "$PUBLIC_KEY_PATH" ]; then
  echo "Password RSA key pair is incomplete in '$OUT_DIR'." >&2
  echo "Remove the existing key file or restore the missing pair file, then run again." >&2
  exit 1
fi

openssl genpkey \
  -algorithm RSA \
  -pkeyopt rsa_keygen_bits:2048 \
  -out "$PRIVATE_KEY_PATH"

openssl pkey \
  -in "$PRIVATE_KEY_PATH" \
  -pubout \
  -out "$PUBLIC_KEY_PATH"

chmod 600 "$PRIVATE_KEY_PATH"
chmod 644 "$PUBLIC_KEY_PATH"

printf "\nGenerated password RSA key pair:\n"
printf "  private: %s\n" "$PRIVATE_KEY_PATH"
printf "  public:  %s\n" "$PUBLIC_KEY_PATH"
