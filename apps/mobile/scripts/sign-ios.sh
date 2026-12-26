#!/usr/bin/env bash
# Signs the archived iPhone app for the App Store: App.xcarchive -> HummyTummy.ipa,
# both in $RUNNER_TEMP.
#
# Letting Xcode do all of it fails for us. A signature carries a rule about who
# signed it, and Xcode writes the account's name into that rule with its "ç" in
# two pieces (c + cedilla), while the certificate has it in one. App Store Connect
# compares bytes and answers "Invalid Signature"
# (https://developer.apple.com/forums/thread/843700). So we sign once more with a
# rule that names the team by its id. That takes a certificate whose key we hold:
# one is made here, its key never leaves this machine, and the workflow revokes it
# when Apple has taken the build.
set -euo pipefail
cd "$RUNNER_TEMP"
scripts="$GITHUB_WORKSPACE/apps/mobile/scripts"

/usr/bin/openssl req -new -newkey rsa:2048 -nodes -keyout signing.key -out signing.csr -subj '/CN=HummyTummy' 2> /dev/null
node "$scripts/app-store.mjs" certificate signing.csr signing.cer > certificate.id

password=$(/usr/bin/openssl rand -hex 16)
keychain="$RUNNER_TEMP/signing.keychain-db"
/usr/bin/openssl x509 -inform DER -in signing.cer -out signing.pem
/usr/bin/openssl pkcs12 -export -inkey signing.key -in signing.pem -out signing.p12 -passout "pass:$password"
curl -fsS --retry 3 -o issuer.cer https://www.apple.com/certificateauthority/AppleWWDRCAG3.cer
security create-keychain -p "$password" "$keychain"
security set-keychain-settings -lut 7200 "$keychain"
security unlock-keychain -p "$password" "$keychain"
security import issuer.cer -k "$keychain"
security import signing.p12 -k "$keychain" -P "$password" -T /usr/bin/codesign -T /usr/bin/xcodebuild
security set-key-partition-list -S apple-tool:,apple: -s -k "$password" "$keychain" > /dev/null
security list-keychains -d user -s "$keychain" "$HOME/Library/Keychains/login.keychain-db"
rm signing.key signing.p12
identity=$(security find-identity -v -p codesigning "$keychain" | awk '$1 == "1)" { print $2 }')
[ -n "$identity" ] || { echo "::error::The new certificate is not usable"; exit 1; }

# Xcode picks the profile, the entitlements and what goes into the .ipa.
printf '%s' "$APPSTORE_KEY_P8" > key.p8
/usr/libexec/PlistBuddy -c 'Add :method string app-store-connect' -c 'Add :destination string export' \
  -c "Add :teamID string $APPLE_TEAM_ID" export.plist
xcodebuild -exportArchive -archivePath App.xcarchive -exportOptionsPlist export.plist \
  -exportPath export -allowProvisioningUpdates -authenticationKeyPath "$RUNNER_TEMP/key.p8" \
  -authenticationKeyID "$APPSTORE_KEY_ID" -authenticationKeyIssuerID "$APPSTORE_ISSUER_ID"
unzip -q export/*.ipa -d ipa
app=ipa/Payload/App.app

security cms -D -i "$app/embedded.mobileprovision" > profile.plist
python3 - "$app" <<'PY' || { echo "::error::The profile does not know the new certificate"; exit 1; }
import plistlib, sys
known = plistlib.load(open('profile.plist', 'rb'))['DeveloperCertificates']
sys.exit(open('signing.cer', 'rb').read() not in known)
PY

cat > rule.txt <<EOF
designated => anchor apple generic and certificate leaf[subject.OU] = "$APPLE_TEAM_ID" and certificate 1[field.1.2.840.113635.100.6.2.1] /* exists */
EOF
codesign -d --entitlements - --xml "$app" > rights.plist
if [ -d "$app/Frameworks" ]; then
  find "$app/Frameworks" -mindepth 1 -maxdepth 1 -print0 \
    | xargs -0 -n 1 codesign --force --timestamp=none --sign "$identity" -r rule.txt
fi
codesign --force --timestamp=none --sign "$identity" -r rule.txt --entitlements rights.plist "$app"

# The check App Store Connect makes.
codesign --verify --deep --strict --verbose=2 "$app"
codesign -d --entitlements - --xml "$app" > signed.plist
# An app signed without this right installs fine and never gets a notification.
[ "$(/usr/libexec/PlistBuddy -c 'Print :aps-environment' signed.plist)" = production ] \
  || { echo "::error::The signed app has no right to notifications"; exit 1; }

(cd ipa && zip -qry "$RUNNER_TEMP/HummyTummy.ipa" .)
