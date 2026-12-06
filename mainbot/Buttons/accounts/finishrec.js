const { handleFinishRecButton } = require("../../../autosecure/utils/secure/otpRecoveryFlow");

module.exports = {
    name: "finishrec",
    userOnly: true,
    callback: async (client, interaction) => {
        try {
            return await handleFinishRecButton(client, interaction);
        } catch (error) {
            console.error("[FINISHREC_BUTTON] Error processing finishrec:", error);
            if (interaction.deferred || interaction.replied) {
                return interaction.editReply({
                    content: "An error occurred while retrying OTP finish.",
                    ephemeral: true
                }).catch(() => {});
            }
            return interaction.reply({
                content: "An error occurred while retrying OTP finish.",
                ephemeral: true
            }).catch(() => {});
        }
    }
};
