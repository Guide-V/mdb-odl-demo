# Kafka Connect with the Debezium Oracle connector, Oracle JDBC 23.26.x,
# and the MongoDB Kafka connector.
# Debezium 3.7.1 is the current stable release past 3.6 and is tested with
# Oracle AI Database 26ai (23.26). The base image already ships the Oracle
# connector; this build pins the JDBC driver and adds the MongoDB sink.

FROM quay.io/debezium/connect:3.7.1.Final

ARG OJDBC_VERSION=23.26.1.0.0
ARG MONGO_KAFKA_VERSION=3.1.3

USER root
RUN set -eu; \
    if ! command -v curl >/dev/null 2>&1; then \
      if command -v microdnf >/dev/null 2>&1; then microdnf install -y curl && microdnf clean all; \
      elif command -v dnf >/dev/null 2>&1; then dnf install -y curl && dnf clean all; \
      else apt-get update && apt-get install -y curl && rm -rf /var/lib/apt/lists/*; \
      fi; \
    fi; \
    plugin="/kafka/connect/debezium-connector-oracle"; \
    test -d "$plugin"; \
    rm -f "$plugin"/ojdbc11-*.jar; \
    curl -fsSL -o "$plugin/ojdbc11-${OJDBC_VERSION}.jar" \
      "https://repo1.maven.org/maven2/com/oracle/database/jdbc/ojdbc11/${OJDBC_VERSION}/ojdbc11-${OJDBC_VERSION}.jar"; \
    mkdir -p /kafka/connect/mongodb-kafka-connect; \
    curl -fsSL -o "/kafka/connect/mongodb-kafka-connect/mongo-kafka-connect-${MONGO_KAFKA_VERSION}-all.jar" \
      "https://repo1.maven.org/maven2/org/mongodb/kafka/mongo-kafka-connect/${MONGO_KAFKA_VERSION}/mongo-kafka-connect-${MONGO_KAFKA_VERSION}-all.jar"; \
    test -s "$plugin/ojdbc11-${OJDBC_VERSION}.jar"; \
    test -s "/kafka/connect/mongodb-kafka-connect/mongo-kafka-connect-${MONGO_KAFKA_VERSION}-all.jar"; \
    chown -R kafka:kafka /kafka/connect/mongodb-kafka-connect "$plugin/ojdbc11-${OJDBC_VERSION}.jar"

USER kafka
