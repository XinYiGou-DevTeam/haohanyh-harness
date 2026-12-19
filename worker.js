import { handleEdgeRequest } from './server/edgeGateway.ts'

// eslint-disable-next-line import/no-default-export
export default { fetch: handleEdgeRequest }
