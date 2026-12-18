# Retire the old ledger only after the v2 owner signs off

Do not run these steps to start or test v2. They are for later, after v2 is verified and the owner asks to retire the old system. Nothing in this checklist should be run against the new `cash-ledger-postgres` project, and none of it deletes or changes the old spreadsheet in Drive.

## Old server container and old private data volume

1. Confirm the public HTTPS hostname now resolves to v2 using `/readyz` (`store:postgres`). Repoint or remove any proxy location to the old port before the old container is removed. Check both the intended new app and any routes that operated only the old service. The old Docker project used the container name `cash-ledger-api` and named volume `cash_ledger_private_data`. The new project uses different service/container/volume identities.
2. Inspect the exact old container, project/work directory, and data volume on the server:

```sh
docker inspect -f 'image={{.Config.Image}} project={{index .Config.Labels "com.docker.compose.project"}} working_dir={{index .Config.Labels "com.docker.compose.project.working_dir"}}' cash-ledger-api
docker inspect -f '{{range .Mounts}}{{printf "%s %s %s\n" .Type .Name .Destination}}{{end}}' cash-ledger-api
docker port cash-ledger-api
```

Stop if this does not show the old checkout, old port 6099 and `volume cash_ledger_private_data /data`. If the working directory label is blank, locate the old Compose YAML manually. Do not use the new checkout.

3. Enter the old checkout (`cd /path/printed/above`), then run the guarded sequence below. This does not stop or remove unrelated projects. It removes only the old service, then the exact old data volume. Volume removal destroys old receipt bytes/sessions. If you want to keep those test files, stop after `rm -f api` and skip volume deletion.

```sh
old_id=$(docker inspect -f '{{.Id}}' cash-ledger-api) &&
old_project=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$old_id") &&
old_service=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.service"}}' "$old_id") &&
old_data=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$old_id") &&
[ -n "$old_project" ] && [ "$old_project" != cash-ledger-postgres ] &&
[ "$old_service" = api ] && [ "$old_data" = cash_ledger_private_data ] &&
old_compose_id=$(docker compose -p "$old_project" -f docker-compose.yml ps -q api) &&
[ -n "$old_compose_id" ] &&
[ "$(docker inspect -f '{{.Id}}' "$old_compose_id")" = "$old_id" ] &&
docker compose -p "$old_project" -f docker-compose.yml stop api &&
docker compose -p "$old_project" -f docker-compose.yml rm -f api &&
docker volume rm cash_ledger_private_data
```

If the guard stops, do not substitute broad flags. Inspect the labels and paths. If a container still uses the volume, Docker will refuse the volume removal; do not force it. Also don't use a system prune or `down -v` from an unknown directory.

4. Verify old listeners are gone and v2 still works:

```sh
docker ps --format '{{.Names}} {{.Ports}}'
sudo ss -ltnp 'sport = :6099'
curl --max-time 3 -fsS http://127.0.0.1:6099/healthz
curl -fsS http://127.0.0.1:6100/readyz
```

There should be no listener on port 6099 and the old curl should fail to connect. On the new port, `/readyz` should still return `store:postgres`. Remove any obsolete port-forwarding rule for 6099 and recheck the HTTPS proxy. Nothing here deletes the old Google Sheet or Drive receipts. Keep access to old files only as long as you need it; revoking the old service account's Drive grant is a separate optional owner step if nothing else uses it.

## Apps Script

1. In the Google account that owns **Cash Ledger**, open the project editor (not the spreadsheet). Go to **Deploy → Manage deployments**. Match the previously working public `/exec` by its deployment ID; select it, click **Archive deployment** in the upper right, and confirm the move to Archived. Check every active Cash Ledger versioned deployment; archive any other active old web-app versioned deployment you own, including private `/exec` if one is actually listed. Do not act on any other person's project. Do not delete the project, versions or spreadsheet.
2. The known private test link ends in `/dev`: that is the automatic head test link, not a versioned deployment. It only works for script editors and cannot be separately archived through Manage deployments. Leave it editor-only and do not distribute it. If the owner specifically wants it to stop rendering the ledger even for editors, a separate, deliberate change to the saved head web handler (after backing up the old code) is required; archiving the public version alone does not disable the head. This is not needed to remove public access. Do not touch the spreadsheet for either step.
3. Open the retired public `/exec` once in a signed-out/private browser. Do not treat a status code alone as proof: it should no longer show the ledger or sign-in form. If `/dev` is tested anonymously, it must not show the app. Leave the spreadsheet and its Drive folder where they are.

Official references: [Archive a versioned deployment](https://developers.google.com/apps-script/concepts/deployments), [editor-only test deployments](https://developers.google.com/apps-script/guides/web), and [Compose volume-removal behavior](https://docs.docker.com/reference/cli/docker/compose/down/).
