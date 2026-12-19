# Publish an APK

Runs inside the build job that produced the APK, once the APK file exists.
Inputs: `APK`, `VERSION` (1.9.0), `CODE` (versionCode, 13).

## 1. Upload

```sh
tools google-drive upload \
  --file-path "$APK" \
  --name "cash-ledger-${VERSION}-${CODE}.apk" \
  --mime-type application/vnd.android.package-archive --json
```

Take `.file.id` as `FILE_ID`.

## 2. Share anyone with reader

```sh
tools google-drive share --file-id "$FILE_ID" --role reader --type anyone --json
```

## 3. Build the link

```
https://drive.usercontent.google.com/download?id=$FILE_ID&export=download&confirm=t
```

Do not use `drive.google.com/uc?export=download`: for an APK it returns Drive's
virus-scan page instead of the file.

## 4. Prune to five

```sh
tools google-drive search --query "name contains 'cash-ledger-' and trashed = false" --limit 100 --json
```

Keep the names matching `^cash-ledger-[0-9]+\.[0-9]+\.[0-9]+-[0-9]+\.apk$`, sort
by the trailing version code, highest first, keep five, delete the rest:

```sh
tools google-drive delete --file-id "$OLD_ID" --json
```

Names that do not match the pattern are never touched.

## 5. Rewrite the index

Entry shape, newest first, at most five:

```json
{
  "version": "1.9.0",
  "versionCode": 13,
  "fileId": "1m8CPkrl_gYj1mVrwP3Nn5ejuzRMCbWJ-",
  "size": 24812009,
  "sha256": "5f95c8e2db754879ec27991fa5fffd078c732fce1157c4ecabe05b4e619e1437",
  "builtAt": "2026-12-19T02:03:11+02:00",
  "url": "https://drive.usercontent.google.com/download?id=1m8CPkrl_gYj1mVrwP3Nn5ejuzRMCbWJ-&export=download&confirm=t"
}
```

Top level: `{"updated": "<iso timestamp>", "releases": [ ... ]}`.
`size` is `stat -c%s "$APK"`, `sha256` is `sha256sum "$APK"`.

```sh
tools google-drive update \
  --file-id 1hRjHp9DNRqT3kQrb0NIJAY_9lRH2AtDU \
  --content "$(cat index.json)" --mime-type application/json --json
```

The file keeps its public sharing across an update. If the update fails, re-create
it and share it again:

```sh
tools google-drive upload --file-path index.json \
  --name 'cash-ledger-releases.json' --mime-type application/json --json
tools google-drive share --file-id "$NEW_INDEX_ID" --role reader --type anyone --json
```

## 6. Sync the README

From the repository root:

```sh
RELEASE_INDEX_URL='https://drive.google.com/uc?export=download&id=1hRjHp9DNRqT3kQrb0NIJAY_9lRH2AtDU' \
  node .github/scripts/sync-release-links.mjs
```

It prints `README updated with ...` or `README already current`, and exits 0 even
when the index cannot be fetched, so commit only when it printed an update:

```sh
git status --porcelain README.md
git add README.md
git commit -m "docs: APK <version>"
git push
```

## Constants

- Index file id: `1hRjHp9DNRqT3kQrb0NIJAY_9lRH2AtDU`
- Index public URL: `https://drive.google.com/uc?export=download&id=1hRjHp9DNRqT3kQrb0NIJAY_9lRH2AtDU`
- Drive account: the account that owns the release index
- Kept builds: 5
