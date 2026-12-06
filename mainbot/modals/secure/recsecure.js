const { handleRecsecureModal } = require("../../../autosecure/utils/secure/otpRecoveryFlow");

module.exports = {
    name: "recsecure",
    userOnly: true,
    callback: handleRecsecureModal
};
