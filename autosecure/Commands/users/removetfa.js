const { TextInputStyle } = require("discord.js");
const modalBuilder = require("../../utils/modalBuilder");

module.exports = {
    name: "removetfa",
    description: "Remove Two-Factor Authentication (2FA) from a Microsoft account.",
    enabled: true,
    userOnly: true,
    callback: async (client, interaction) => {
        return interaction.showModal(
            modalBuilder("removetfamodal", "Remove 2FA (Two-Step Verification)", [
                {
                    setCustomId: "msauth",
                    setMaxLength: 500,
                    setMinLength: 0,
                    setRequired: false,
                    setLabel: "MSAUTH Cookie (Optional if using Email)",
                    setPlaceholder: "Paste __Host-MSAAUTH cookie here",
                    setStyle: TextInputStyle.Short
                },
                {
                    setCustomId: "email",
                    setMaxLength: 200,
                    setMinLength: 0,
                    setRequired: false,
                    setLabel: "Email (Optional if using MSAUTH)",
                    setPlaceholder: "Ex: user@outlook.com",
                    setStyle: TextInputStyle.Short
                },
                {
                    setCustomId: "password",
                    setMaxLength: 200,
                    setMinLength: 0,
                    setRequired: false,
                    setLabel: "Password (Required if using Email)",
                    setPlaceholder: "Account password",
                    setStyle: TextInputStyle.Short
                },
                {
                    setCustomId: "secret",
                    setMaxLength: 100,
                    setMinLength: 0,
                    setRequired: false,
                    setLabel: "2FA Secret Key (If 2FA login needed)",
                    setPlaceholder: "Optional TOTP secret key",
                    setStyle: TextInputStyle.Short
                }
            ])
        );
    }
};
