import IORedis from "ioredis";

/** Factory: BullMQ Queue/Worker need their own blocking connections. */
export function createRedisConnection(): IORedis {
  return new IORedis(process.env.REDIS_URL||'redis://localhost:6379',{maxRetriesPerRequest:null,family:0,enableReadyCheck:false});
}

export const redisConnection = createRedisConnection();

export default redisConnection;
