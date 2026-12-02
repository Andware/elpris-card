#!/usr/bin/env bash
# Udgiv Elpris Card på GitHub og (valgfrit) indsend til HACS default.
#
# Kræver: git, gh (GitHub CLI, logget ind med `gh auth login`), python3
#
#   ./publish.sh            # trin 1: repo, push, validering og release
#   ./publish.sh hacs       # trin 2: fork hacs/default og opret pull request
#
# Kør scriptet fra den udpakkede mappe (elpris-card/).
set -euo pipefail

OWNER="Andware"
REPO="elpris-card"
FULL="$OWNER/$REPO"
VERSION="$(grep -o 'const CARD_VERSION = "[^"]*"' dist/elpris-card.js | cut -d'"' -f2)"
TAG="v$VERSION"
DESC="Lovelace-kort med elpriser fra Energi Data Service – med/uden afgifter, 12/24/36 timer og forecast"
TOPICS="home-assistant,hacs,lovelace,lovelace-card,custom-card,energi-data-service,elpris,electricity-prices,denmark"

say() { printf '\n\033[1;32m▶ %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m✖ %s\033[0m\n' "$*" >&2; exit 1; }

command -v gh >/dev/null || die "GitHub CLI mangler: brew install gh"
gh auth status >/dev/null 2>&1 || die "Log ind først: gh auth login"
[ -f dist/elpris-card.js ] && [ -f hacs.json ] || die "Kør scriptet fra elpris-card-mappen"
ME="$(gh api user -q .login)"
[ "$ME" = "$OWNER" ] || die "Du er logget ind som '$ME', men repoet tilhører '$OWNER'"

# ---------------------------------------------------------------- trin 2
if [ "${1:-}" = "hacs" ]; then
  RELEASE_URL="$(gh release view "$TAG" -R "$FULL" --json url -q .url)" || die "Release $TAG findes ikke – kør ./publish.sh først"
  RUN_URL="$(gh run list -R "$FULL" --workflow validate.yml --status success --limit 1 --json url -q '.[0].url')"
  [ -n "$RUN_URL" ] || die "Ingen grøn kørsel af validate.yml – ret fejlene og kør ./publish.sh igen"

  say "Forker hacs/default og synkroniserer forken"
  gh repo fork hacs/default --clone=false >/dev/null 2>&1 || true
  FORK="$ME/default"
  [ "$(gh repo view "$FORK" --json parent -q '.parent.owner.login + "/" + .parent.name' 2>/dev/null)" = "hacs/default" ] \
    || die "$FORK er ikke en fork af hacs/default (har du et andet repo ved navn 'default'?)"
  gh repo sync "$FORK" --source hacs/default --branch master >/dev/null
  WORK="$(mktemp -d)"
  gh repo clone "$FORK" "$WORK/default" -- --depth 1 -q
  cd "$WORK/default"
  git checkout -q -B "add-$REPO" origin/master

  say "Tilføjer $FULL til ./plugin (alfabetisk)"
  python3 - "$FULL" <<'PY'
import json, sys
entry = sys.argv[1]
with open("plugin") as f:
    items = json.load(f)
if any(x.lower() == entry.lower() for x in items):
    sys.exit("findes allerede i listen")
items.append(entry)
items.sort(key=str.lower)
with open("plugin", "w") as f:
    json.dump(items, f, indent=2)  # samme format som filen: ingen afsluttende linjeskift
PY
  git diff --stat
  git commit -qam "Adds new plugin [$FULL]"
  git push -q -f origin "add-$REPO"

  say "Opretter pull request mod hacs/default"
  # Skrives til en fil: en heredoc inde i $( ... ) fejler i macOS' bash 3.2 ved apostroffer
  BODY_FILE="$WORK/pr-body.md"
  cat > "$BODY_FILE" <<EOF
## Checklist

- [x] I've read the [publishing documentation](https://hacs.xyz/docs/publish/start).
- [x] I've added the [HACS action](https://hacs.xyz/docs/publish/action) to my repository.
- [ ] (For integrations only) I've added the [hassfest action](https://developers.home-assistant.io/blog/2020/04/16/hassfest/) to my repository.
- [x] The actions are passing without any disabled checks in my repository.
- [x] I've added a link to the action run on my repository below in the links section.
- [x] I've created a new release of the repository after the validation actions were run successfully.

## Links

Link to current release: <$RELEASE_URL>
Link to successful HACS action (without the \`ignore\` key): <$RUN_URL>
Link to successful hassfest action (if integration): <>
EOF
  gh pr create -R hacs/default --base master --head "$ME:add-$REPO" \
    --title "Adds new plugin [$FULL]" --body-file "$BODY_FILE"
  say "Færdig. Bed ikke om review – HACS-teamet tager PR'erne i rækkefølge."
  exit 0
fi

# ---------------------------------------------------------------- trin 1
say "Klargør $FULL ($TAG)"
if gh repo view "$FULL" >/dev/null 2>&1; then
  echo "Repoet findes – opdaterer det."
  SRC="$(pwd)"
  WORK="$(mktemp -d)"
  gh repo clone "$FULL" "$WORK/repo" -- -q
  # kopier filer oven i det eksisterende repo (bevarer historik)
  (cd "$SRC" && tar --exclude .git --exclude demo/states.js -cf - .) | (cd "$WORK/repo" && tar -xf -)
  cd "$WORK/repo"
  git checkout -q main 2>/dev/null || git checkout -q -b main
else
  echo "Opretter nyt offentligt repo."
  [ -d .git ] || git init -q -b main
  git add -A
  git commit -qm "Elpris Card $TAG" || true
  gh repo create "$FULL" --public --source . --remote origin --description "$DESC" >/dev/null
fi

say "Sætter beskrivelse, topics og issues (krav i HACS)"
gh repo edit "$FULL" --description "$DESC" --enable-issues --add-topic "$TOPICS" >/dev/null

say "Committer og pusher"
git add -A
if ! git diff --cached --quiet; then
  git commit -qm "Elpris Card $TAG"
fi
git push -q -u origin main

say "Venter på HACS-validering (validate.yml)"
SHA="$(git rev-parse HEAD)"

# Workflow-filen skal ligge i repoet (mappen .github skjules af Finder og kan gå tabt ved udpakning)
gh api "repos/$FULL/contents/.github/workflows/validate.yml" >/dev/null 2>&1 \
  || die ".github/workflows/validate.yml mangler i repoet. Tjek at mappen .github er med (ls -la) og kør igen."

# Actions skal være slået til
[ "$(gh api "repos/$FULL/actions/permissions" -q .enabled 2>/dev/null)" = "true" ] \
  || die "GitHub Actions er slået fra: Settings → Actions → General → Allow all actions"

find_run() {
  gh run list -R "$FULL" --workflow validate.yml --limit 20 --json databaseId,headSha \
    -q ".[] | select(.headSha==\"$SHA\") | .databaseId" 2>/dev/null | head -1
}

RUN_ID=""
DISPATCHED=""
i=0
while [ $i -lt 36 ]; do   # op til 3 minutter
  RUN_ID="$(find_run)"
  [ -n "$RUN_ID" ] && break
  # Ingen kørsel efter 30 sek. (fx intet nyt at pushe): start den manuelt
  if [ $i -eq 6 ] && [ -z "$DISPATCHED" ]; then
    echo "Ingen automatisk kørsel – starter validate.yml manuelt."
    gh workflow run validate.yml -R "$FULL" --ref main >/dev/null 2>&1 && DISPATCHED=1
  fi
  printf '.'
  sleep 5
  i=$((i + 1))
done
echo
[ -n "$RUN_ID" ] || die "Fandt ingen kørsel af validate.yml for $SHA – se https://github.com/$FULL/actions"
gh run watch "$RUN_ID" -R "$FULL" --exit-status || die "HACS-valideringen fejlede – se: gh run view $RUN_ID -R $FULL --log-failed"

say "Opretter release $TAG"
if gh release view "$TAG" -R "$FULL" >/dev/null 2>&1; then
  echo "Release $TAG findes allerede – springer over."
else
  NOTES="$(awk -v v="## $VERSION" '$0==v{f=1;next} /^## /{f=0} f' CHANGELOG.md)"
  gh release create "$TAG" -R "$FULL" --title "$TAG" --notes "$NOTES" --target main
fi

say "Færdig: https://github.com/$FULL/releases/tag/$TAG"
echo "Release-workflowet vedhæfter elpris-card.js om et øjeblik."
echo "Næste trin, når du vil i HACS' standardliste:  ./publish.sh hacs"
