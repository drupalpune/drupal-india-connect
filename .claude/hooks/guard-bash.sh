#!/usr/bin/env bash
# PreToolUse guard for Bash. Blocks the few commands in this project that ship
# to production or break shared state, so Claude can run everything else with
# fewer approval prompts. See CLAUDE.md, "Claude permissions and guard hook".
#
#   deny  semver tag push / --tags / refs/tags   (a tag push IS the deploy)
#   deny  gh workflow run deploy, gh release create
#   deny  force-push to main/master
#   deny  drush cex / config:export without --destination
#   ask   plain push to main/master
#
# The issue agent's agent:deploy step may tag and deploy: start that Claude
# session with DAC_ALLOW_DEPLOY=1 in its environment.
#
# Reads the hook JSON on stdin; prints a permission decision as JSON, or
# nothing to fall through to the normal permission rules.

set -u

if ! command -v jq >/dev/null 2>&1; then
  echo '{"systemMessage":"guard-bash.sh: jq is not installed, so the deploy/push guard is OFF. Install jq."}'
  exit 0
fi

input="$(cat)"
cmd="$(printf '%s' "$input" | jq -r '.tool_input.command // empty')"
cwd="$(printf '%s' "$input" | jq -r '.cwd // empty')"
[ -n "$cmd" ] || exit 0

decide() { # $1 = deny|ask, $2 = reason
  jq -n --arg d "$1" --arg r "$2" \
    '{hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:$d,permissionDecisionReason:$r}}'
  exit 0
}

# Check each simple command separately (split on ; && || | and newlines).
segments="$(printf '%s\n' "$cmd" | sed -E 's/(&&|\|\||;|\|)/\n/g')"

while IFS= read -r seg; do
  # Drop leading env assignments and whitespace.
  seg="$(printf '%s' "$seg" | sed -E 's/^[[:space:]]*([A-Za-z_][A-Za-z0-9_]*=[^[:space:]]*[[:space:]]+)*//')"
  [ -n "$seg" ] || continue
  # shellcheck disable=SC2206
  words=($seg)

  # --- git push ---------------------------------------------------------
  if [ "${words[0]:-}" = git ]; then
    # Skip git's global options (-C dir, -c k=v, --no-pager…) to find the subcommand.
    i=1
    while [ $i -lt ${#words[@]} ]; do
      case "${words[$i]}" in
        -C|-c) i=$((i+2)) ;;
        -*) i=$((i+1)) ;;
        *) break ;;
      esac
    done
    if [ "${words[$i]:-}" = push ]; then
      force=0; refs=()
      for w in "${words[@]:$((i+1))}"; do
        w="${w//\"/}"; w="${w//\'/}"
        case "$w" in
          --tags|--follow-tags|--mirror)
            [ "${DAC_ALLOW_DEPLOY:-}" = 1 ] || decide deny "git push $w pushes tags, and a semver tag push deploys to production (.github/workflows/deploy.yml). Releases are a human's call; the issue agent sets DAC_ALLOW_DEPLOY=1." ;;
          -f|--force|--force-with-lease*|--force-if-includes) force=1 ;;
          -*) ;;
          *) refs+=("$w") ;;
        esac
      done
      cur="$(git -C "${cwd:-.}" branch --show-current 2>/dev/null)"
      # refs[0] is the remote; the rest are refspecs.
      for r in "${refs[@]:1}"; do
        dst="${r##*:}"; dst="${dst#+}"; dst="${dst#refs/heads/}"
        [ "$dst" = HEAD ] && dst="$cur"
        [ "${r#+}" != "$r" ] && force=1
        if [[ "$dst" =~ ^refs/tags/ || "$dst" =~ ^v?[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
          [ "${DAC_ALLOW_DEPLOY:-}" = 1 ] || decide deny "Pushing tag '$dst' deploys to production (.github/workflows/deploy.yml). Releases are a human's call; the issue agent sets DAC_ALLOW_DEPLOY=1."
        fi
        if [ "$dst" = main ] || [ "$dst" = master ]; then
          [ $force = 1 ] && decide deny "Force-push to $dst: main is branch-protected. Undo with a revert commit."
          decide ask "Direct push to $dst. Push a branch and open a PR instead, unless asked."
        fi
      done
      # No refspec: pushes the current branch.
      if [ ${#refs[@]} -le 1 ]; then
        if [ "$cur" = main ] || [ "$cur" = master ]; then
          [ $force = 1 ] && decide deny "Force-push to $cur: main is branch-protected. Undo with a revert commit."
          decide ask "Direct push of $cur. Push a branch and open a PR instead, unless asked."
        fi
      fi
    fi
  fi

  # --- gh: deploy workflow / releases -------------------------------------
  if [ "${words[0]:-}" = gh ]; then
    if [ "${words[1]:-}" = workflow ] && [ "${words[2]:-}" = run ] && [[ "$seg" =~ deploy ]]; then
      [ "${DAC_ALLOW_DEPLOY:-}" = 1 ] || decide deny "gh workflow run deploy deploys to production. Releases are a human's call; the issue agent sets DAC_ALLOW_DEPLOY=1."
    fi
    if [ "${words[1]:-}" = release ] && [ "${words[2]:-}" = create ]; then
      [ "${DAC_ALLOW_DEPLOY:-}" = 1 ] || decide deny "gh release create pushes a tag, which deploys to production."
    fi
  fi

  # --- bare drush cex -----------------------------------------------------
  # Only when drush is the command run (drush, vendor/bin/drush, ddev drush,
  # php … vendor/bin/drush), not when "drush cex" appears in an argument.
  sub=""
  for j in 0 1 2 3 4; do
    w="${words[$j]:-}"
    case "$w" in
      drush|*/drush) sub="${words[$((j+1))]:-}"; break ;;
      ddev|php|-d|disable_functions=*) ;;
      *) break ;;
    esac
  done
  if [[ "$sub" =~ ^(cex|config:export|config-export)$ ]] && ! [[ "$seg" =~ --destination ]]; then
    decide deny "Bare drush cex rewrites config/sync wholesale and has resurrected event_platform_scheduler.settings, which breaks the production cim. Export with --destination=/var/www/html/cex-full -y and copy only the files you mean to change (CLAUDE.md, Config)."
  fi
done <<< "$segments"

exit 0
