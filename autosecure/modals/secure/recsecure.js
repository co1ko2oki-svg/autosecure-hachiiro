const { handleRecsecureModal } = require("../../utils/secure/otpRecoveryFlow");

module.exports = {
    name: "recsecure",
    userOnly: true,
    callback: handleRecsecureModal
};
