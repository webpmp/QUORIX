#!/usr/bin/env bash
set -u

CHANNELS=(
  "Bloomberg Tech|UCrM7B7SL_g1edFOnmj-SDKg"
  "CNBC Television|UCrp_UI8XtuYfpiqluWLD7Lw"
  "Forbes|UCmh7afBz-uWwOSSNTqUBAhg"
  "Schwab Network|UCqoSrYgusd8ZddtMoWhjHYA"
)

echo "QUORIX YouTube RSS Network Diagnostic ($(date -u '+%Y-%m-%dT%H:%M:%SZ'))"
echo "----------------------------------------------------------------"

for entry in "${CHANNELS[@]}"; do
  name="${entry%%|*}"
  id="${entry##*|}"
  url="https://www.youtube.com/feeds/videos.xml?channel_id=${id}"

  tmp_headers=$(mktemp)
  tmp_body=$(mktemp)

  http_status=$(curl -sS -D "$tmp_headers" -o "$tmp_body" -w "%{http_code}" "$url" 2>/dev/null || echo "000")
  content_type=$(grep -i '^content-type:' "$tmp_headers" | head -n 1 | cut -d':' -f2- | tr -d '\r' | xargs || true)
  server_hdr=$(grep -i '^server:' "$tmp_headers" | head -n 1 | cut -d':' -f2- | tr -d '\r' | xargs || true)

  if grep -q '<feed' "$tmp_body" 2>/dev/null; then
    valid_xml="yes"
    entry_count=$(grep -c '<entry>' "$tmp_body" 2>/dev/null || echo "0")
  else
    valid_xml="no"
    entry_count="0"
  fi

  echo "${name} (${id})"
  echo "  HTTP Status : ${http_status}"
  echo "  Content-Type: ${content_type:-unknown}"
  echo "  Server      : ${server_hdr:-unknown}"
  echo "  Valid XML   : ${valid_xml}"
  echo "  Entries     : ${entry_count}"

  rm -f "$tmp_headers" "$tmp_body"
  sleep 1
done

echo "----------------------------------------------------------------"
exit 0
