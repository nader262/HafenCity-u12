'use strict';
/* Subscribable team calendar feed: GET /api/calendar?token=<private>
   Token issue/rotate/revoke lives in api/store.js (authenticated
   calendar-token-* actions); this file only delegates the GET so the
   subscription URL stays short and stable. */
const store = require('./store.js');
module.exports = (req, res) => store.__calendar(req, res);
