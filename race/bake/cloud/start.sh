#!/usr/bin/env bash
# start.sh [NAME]: gets a Colab machine with a graphics card and puts Bloodshot on it. Then: RACE_CLOUD=NAME ../bake.sh
# When you are done: colab stop -s NAME
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); name=${1:-race-bake}
work=${RACE_WORK:-/run/media/oddofrancesco/T6-7/Coding/Personal/scratch/blood-race-refs}
colab new -s "$name" --gpu L4 || colab new -s "$name" --gpu T4
# a key only for this machine
[ -f ~/.cache/race-bake-key ] || { ssh-keygen -q -t ed25519 -N '' -C race-bake -f ~/.cache/race-bake-key; }
cp ~/.cache/race-bake-key.pub "$work/key.pub" 2>/dev/null || ssh-keygen -y -f ~/.cache/race-bake-key > "$work/key.pub"
cat > "$work/ssh_config" <<X
Host colab
  HostName $name
  User root
  IdentityFile ~/.cache/race-bake-key
  ProxyCommand colab ssh --proxy-mode -s $name -i "$work/key.pub"
  StrictHostKeyChecking no
  UserKnownHostsFile "$work/known_hosts"
  ControlMaster auto
  ControlPath ${XDG_RUNTIME_DIR:-/run/user/$(id -u)}/race-bake-%p
  ControlPersist 4h
  ServerAliveInterval 20
X
rm -f "$work/known_hosts" # every new machine has a new key
ssh="ssh -F $work/ssh_config"
$ssh colab 'mkdir -p /content/bake'; rsync -a -e "$ssh" "$here/../" colab:/content/bake/
$ssh colab 'bash /content/bake/cloud/setup.sh > /content/setup.log 2>&1; tail -3 /content/setup.log'
