# The race server for linux/amd64. Build it from the race folder, after the web files are ready:
#   docker build --platform linux/amd64 -f server/Dockerfile -t race-server .
# The binary needs a processor from 2013 or later (x86-64-v3).
FROM --platform=linux/amd64 debian:trixie-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates clang curl git lld && rm -rf /var/lib/apt/lists/*
ARG BLOOD=0.0.26
RUN cd /opt \
 && curl -fsSLO "https://github.com/anomalyco/blood/releases/download/v$BLOOD/blood-$BLOOD-linux-x86_64.tar.gz" \
 && curl -fsSL "https://github.com/anomalyco/blood/releases/download/v$BLOOD/SHA256SUMS.txt" | grep " blood-$BLOOD-linux-x86_64.tar.gz$" | sha256sum -c - \
 && mkdir blood && tar -xzf "blood-$BLOOD-linux-x86_64.tar.gz" -C blood && rm "blood-$BLOOD-linux-x86_64.tar.gz"
ENV PATH=/opt/blood:$PATH
WORKDIR /race
COPY workspace.blood package.lock ./
COPY rules rules
COPY server server
# The server needs the rules and nothing else of the game.
RUN sed -i 's/members: .*/members: ["rules", "server"]/' workspace.blood && blood build server.main -o /race/race-server

FROM --platform=linux/amd64 debian:trixie-slim
RUN useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin race
COPY --from=build /race/race-server /usr/local/bin/race-server
COPY web /srv/web
USER 10001
EXPOSE 8090
# Behind a proxy add: --proxy cf-connecting-ip (or x-forwarded-for), so the limits count people and not the proxy.
ENTRYPOINT ["race-server", "--port", "8090", "--root", "/srv/web"]
