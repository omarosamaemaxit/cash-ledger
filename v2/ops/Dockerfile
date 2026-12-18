FROM postgres:17-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends util-linux ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && install -d -o 1000 -g 1000 -m 0700 /backups /data \
 && touch /backups/.volume-initialized /data/.volume-initialized \
 && chown 1000:1000 /backups/.volume-initialized /data/.volume-initialized
COPY backup.sh restore.sh /ops/
USER 1000:1000
ENTRYPOINT []
CMD ["/ops/backup.sh","schedule"]
