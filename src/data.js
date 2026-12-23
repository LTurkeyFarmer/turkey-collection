// Picks the real Firestore data layer, or the in-browser demo one when the address has ?demo.
import * as fire from './data-fire.js';
import * as demoImpl from './data-demo.js';

export const demo = new URLSearchParams(location.search).has('demo');
const impl = demo ? demoImpl : fire;
const pass = (name) => (...a) => impl[name](...a);
export const watchSettings = pass('watchSettings'), saveTimings = pass('saveTimings');
export const watchCustomers = pass('watchCustomers'), saveCustomers = pass('saveCustomers'), assignSpare = pass('assignSpare');
export const watchOrders = pass('watchOrders'), watchQueue = pass('watchQueue');
export const createOrder = pass('createOrder'), completeOrder = pass('completeOrder'), undoComplete = pass('undoComplete'), addDispute = pass('addDispute'), setContacted = pass('setContacted');
export const cancelOrder = pass('cancelOrder'), restoreOrder = pass('restoreOrder'), setTestMode = pass('setTestMode'), finishTesting = pass('finishTesting');
export const loadHistory = pass('loadHistory'), saveWhatsAppHistory = pass('saveWhatsAppHistory');
export const loadWaFixes = pass('loadWaFixes'), saveWaFix = pass('saveWaFix'), saveSeasonDue = pass('saveSeasonDue'), watchHours = pass('watchHours'), watchSeason = pass('watchSeason'), saveDayHours = pass('saveDayHours');
export const watchStaff = pass('watchStaff'), watchRequests = pass('watchRequests');
export const watchChat = pass('watchChat'), sendChat = pass('sendChat');
export const raiseAlert = pass('raiseAlert'), watchOpenAlerts = pass('watchOpenAlerts'), watchMyAlerts = pass('watchMyAlerts'), resolveAlert = pass('resolveAlert');
export const offerOwnership = pass('offerOwnership'), cancelOwnershipOffer = pass('cancelOwnershipOffer');
export const letIn = pass('letIn'), setRole = pass('setRole'), removeStaff = pass('removeStaff'), rejectRequest = pass('rejectRequest');
export const { orderToPickup, sortOrders } = fire;
export const resetDemo = () => demoImpl.resetDemo();
