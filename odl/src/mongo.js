// Shared client options for the laptop replica set.
import { MongoClient } from "mongodb";

export function mongoClient(uri, { maxPoolSize = 20 } = {}) {
  return new MongoClient(uri, {
    // Four Node processes share a 3-node set whose members are capped near 640 MB.
    // The driver default of 100 connections per member per process is about 100 MB
    // of idle sockets on each mongod. 20 covers the API, the projector, and sync-back.
    maxPoolSize,
    // rs.conf electionTimeoutMillis is 4 seconds. Selection has to outlast that,
    // plus the moment Docker takes to kill the container, or a request fails
    // in the gap where a new primary is about to appear.
    serverSelectionTimeoutMS: 12000,
  });
}
