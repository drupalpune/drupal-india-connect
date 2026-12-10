#!/usr/bin/env bash
# Tests for guard-bash.sh: pipes hook payloads through it and checks the
# decision. Run: .claude/hooks/test-guard-bash.sh
# The "on main" cases use a throwaway repo so they don't depend on your branch.

set -u
here="$(cd "$(dirname "$0")" && pwd)"
guard="$here/guard-bash.sh"
mainrepo="$(mktemp -d)"; trap 'rm -rf "$mainrepo"' EXIT
git -C "$mainrepo" init -q -b main
featrepo="$(git -C "$here" rev-parse --show-toplevel)"
pass=0; fail=0

check() { # expected cwd command [env]
  local want="$1" cwd="$2" cmd="$3" env="${4:-}" got
  got="$(jq -n --arg c "$cmd" --arg d "$cwd" '{tool_name:"Bash",tool_input:{command:$c},cwd:$d}' \
    | env $env bash "$guard" | jq -r '.hookSpecificOutput.permissionDecision // "none"' 2>/dev/null)"
  [ -n "$got" ] || got=none
  if [ "$got" = "$want" ]; then pass=$((pass+1)); else fail=$((fail+1)); echo "FAIL want=$want got=$got: $cmd ${env:+($env)}"; fi
}

F="$featrepo"; M="$mainrepo"
# Deploys
check deny  "$F" 'git push origin 1.4.39'
check deny  "$F" 'git push origin v1.4.39'
check deny  "$F" 'git tag 1.4.39 && git push origin 1.4.39'
check deny  "$F" 'git push --tags'
check deny  "$F" 'git push --follow-tags origin feature'
check deny  "$F" 'git push origin refs/tags/1.4.39'
check deny  "$F" 'gh workflow run deploy.yml -f tag=1.4.38'
check deny  "$F" 'gh release create 1.4.39'
check none  "$F" 'git push origin 1.4.39' 'DAC_ALLOW_DEPLOY=1'
check none  "$F" 'gh workflow run deploy.yml -f tag=1.4.38' 'DAC_ALLOW_DEPLOY=1'
# main
check deny  "$F" 'git push --force origin main'
check deny  "$F" 'git push origin +main'
check deny  "$F" 'git push -f origin HEAD:main'
check ask   "$F" 'git push origin main'
check ask   "$F" 'git -C /x push origin HEAD:refs/heads/main'
check ask   "$M" 'git push'
check ask   "$M" 'git push origin HEAD'
check deny  "$M" 'git push --force-with-lease'
# Feature branches pass
check none  "$F" 'git push -u origin worktree-fewer-approvals'
check none  "$F" 'git push --force-with-lease origin my-branch'
check none  "$F" 'git push'
check none  "$F" 'git tag 1.4.39'
check none  "$F" 'gh workflow run issue-triage.yml'
check none  "$F" 'gh pr create --draft --title "x"'
# drush cex
check deny  "$F" 'ddev drush cex -y'
check deny  "$F" 'ddev drush config:export'
check deny  "$F" 'cd /app && php -d disable_functions= vendor/bin/drush cex -y'
check none  "$F" 'ddev drush config:export --destination=/var/www/html/cex-full -y'
check none  "$F" 'ddev drush cim -y'
check none  "$F" 'git commit -m "Do not run drush cex here"'
check none  "$F" 'ls -la'

echo "$pass passed, $fail failed"
[ $fail = 0 ]
