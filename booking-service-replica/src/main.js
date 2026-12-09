import { createBookingServer } from './server.js';

const port = Number(process.env.PORT || 8080);
const { server } = createBookingServer({ build: process.env.BUILD_ID || 'local' });
server.listen(port, '0.0.0.0', () => {
  console.log(`Booking service listening on port ${port}`);
});
