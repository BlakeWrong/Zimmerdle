#!/bin/sh
# One-time Google sign-in, read-only. Run over: ssh -t -L 53682:127.0.0.1:53682 root@TOWER
docker run --rm -it --network host --user 99:100 \
	-v /mnt/user/appdata/zimmerdle-drive/config:/config/rclone \
	rclone/rclone config create gdrive drive scope=drive.readonly >/dev/null && echo "Signed in."
