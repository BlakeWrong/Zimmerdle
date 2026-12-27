#!/bin/sh
# Copies new songs from a Google Drive folder into the music folder.
# Never changes Drive, and never overwrites or deletes anything in the music folder.
SRC="${SRC:-gdrive:Zimmerdle Music}"
DEST="${DEST:-/music/Google Drive}"
EVERY="${EVERY:-120}"
DONE=/state/done.txt
TMP=/state/tmp
umask 0002
touch "$DONE"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }

is_audio() {
	case "$(printf %s "$1" | tr 'A-Z' 'a-z')" in
		*.flac|*.mp3|*.m4a|*.ogg|*.opus|*.wav|*.aac) return 0 ;;
	esac
	return 1
}

# place FILE FOLDER: add it under a free name; skip it if an identical file is there
place() {
	name=$(basename "$1"); base="${name%.*}"; ext="${name##*.}"
	target="$2/$name"; n=2
	mkdir -p "$2" || return 1
	while [ -e "$target" ]; do
		if cmp -s "$1" "$target"; then log "already have $name"; return 0; fi
		target="$2/$base ($n).$ext"; n=$((n + 1))
	done
	# Copy under another extension first, so a half-written song is never picked up.
	if cp "$1" "$target.part" && mv "$target.part" "$target"; then log "added $target"
	else rm -f "$target.part"; return 1; fi
}

# fetch PATH: returns non-zero if it should be tried again next time
fetch() {
	rm -rf "$TMP"; mkdir -p "$TMP/out" || return 1
	file="$TMP/$(basename "$1")"
	rclone copyto "$SRC/$1" "$file" --log-level ERROR </dev/null || return 1
	sub=$(dirname "$1"); folder="$DEST"; [ "$sub" = . ] || folder="$DEST/$sub"
	if is_audio "$1"; then place "$file" "$folder"; return; fi
	if ! unzip -q -o "$file" -d "$TMP/out" </dev/null; then
		log "SKIPPED $1: the zip can't be opened"; return 0
	fi
	folder="$folder/$(basename "${1%.*}")"
	find "$TMP/out" -type f ! -name '._*' > "$TMP/list"
	while IFS= read -r f; do
		if is_audio "$f"; then place "$f" "$folder" || return 1; fi
	done < "$TMP/list"
}

waiting=
while :; do
	if ! rclone listremotes 2>/dev/null | grep -qx 'gdrive:'; then
		[ -n "$waiting" ] || log "waiting for Google sign-in (run login.sh)"; waiting=1
	elif ! rclone lsf "$SRC" -R --files-only --format ip --separator '|' --log-level ERROR > /state/listing; then
		log "couldn't read $SRC; will try again"
	else
		[ -z "$waiting" ] || log "signed in"; waiting=
		while IFS='|' read -r id path; do
			case "$(printf %s "$path" | tr 'A-Z' 'a-z')" in *.zip) ;; *) is_audio "$path" || continue ;; esac
			key="${id:-$path}"
			grep -qxF -- "$key" "$DONE" && continue
			if fetch "$path"; then echo "$key" >> "$DONE"; else log "FAILED $path; will try again"; fi
		done < /state/listing
		rm -rf "$TMP"
	fi
	[ -n "$ONCE" ] && exit 0
	sleep "$EVERY" & wait $!
done
