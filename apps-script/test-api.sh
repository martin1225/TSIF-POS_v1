#!/usr/bin/env bash
# Smoke test against your DEPLOYED Apps Script web app.
#   bash apps-script/test-api.sh "https://script.google.com/macros/s/XXXX/exec" "YOUR_API_KEY"
# Writes ONE test cash sale to the sheet (debtor "0000 Tak Jumpa"), then sends it
# again to prove duplicates are ignored. Delete the test rows afterwards if you like
# (Docs, DocLines and the last row of "Form: Sales Record").
set -euo pipefail
URL="${1:?usage: test-api.sh URL KEY}"
KEY="${2:?usage: test-api.sh URL KEY}"
UUID="test-$(date +%s)"

echo "== ping"
curl -sSL "$URL?action=ping&key=$KEY"; echo

echo "== bootstrap (first 400 chars)"
BOOT=$(curl -sSL "$URL?action=bootstrap&key=$KEY")
echo "${BOOT:0:400}"
echo

BODY=$(cat <<JSON
{"key":"$KEY","action":"submit","docs":[{
  "uuid":"$UUID","doc_type":"CS","temp_no":"T-TEST","datetime":"$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "agent":"Martin","debtor_code":"0000 Tak Jumpa","debtor_name":"0000 Tak Jumpa","shop_name":"",
  "remarks":"UJIAN API - boleh padam","printed":0,
  "lines":[{"item_code":"ORI","item_name":"Original","qty":1,"unit_price":4.5,"expiry_date":"2027-06-18","line_type":"SOLD"}]
}]}
JSON
)

# -L follows Apps Script's redirect; curl turns the POST into a GET on the
# redirect, which is what Apps Script expects. text/plain avoids CORS preflight in browsers.
echo "== submit (expect duplicate:false)"
curl -sSL -H 'Content-Type: text/plain;charset=utf-8' --data "$BODY" "$URL"; echo
echo "== submit again (expect duplicate:true, same doc_no)"
curl -sSL -H 'Content-Type: text/plain;charset=utf-8' --data "$BODY" "$URL"; echo
echo "== wrong key (expect Invalid API key)"
curl -sSL "$URL?action=ping&key=wrong"; echo
