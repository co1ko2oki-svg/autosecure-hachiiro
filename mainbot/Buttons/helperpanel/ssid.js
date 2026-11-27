const { EmbedBuilder } = require('discord.js');

module.exports = {
  name: 'ssidhelp',
  callback: async (client, interaction) => {
    try {
      const embed = new EmbedBuilder()
        .setTitle('SSID Information & Official Authentication')
        .setDescription(
          'An SSID (Minecraft Session Token) is a temporary session credential that grants direct access to a Minecraft account.\n\n' +
          '**Security Notice:**\n' +
          'Unverified third-party `.jar` mods (`SchubiAuthV2.jar`) have been removed from distribution due to security policy.\n\n' +
          '**Recommended Login Flow:**\n' +
          'Use the official Minecraft Launcher or Microsoft OAuth login (`login.live.com`) with your account email, password, and authenticator OTP (`/authcode`). Never load unverified `.jar` files or share your session token with untrusted tools.'
        )
        .setColor('#c6d2dd');

      await interaction.reply({
        embeds: [embed],
        ephemeral: true,
      });
    } catch (error) {
      console.error('Error sending SSID help:', error);
      await interaction.reply({ content: 'There was an error processing your request.', ephemeral: true }).catch(() => {});
    }
  },
};
