const registerCommands = require("../../utils/registerCommands");
const getLocalCmds = require("../../utils/getLocalCmds");
const { join } = require("path");

module.exports = async (client, arg, token) => {
  const clientId = client.user.id;
  const commandsfiles = getLocalCmds(join(__dirname, "..", "..", "commands"));
  const commands = [];

  for (const commandfile of commandsfiles) {
    const { name, description, options, dm_permission } = commandfile;
    const allowDm = dm_permission !== false;
    const obj = {
      name,
      description,
      dm_permission: allowDm,
      contexts: allowDm ? [0, 1, 2] : [0],
      integration_types: allowDm ? [0, 1] : [0]
    };
    if (options?.length > 0) {
      obj.options = options;
    }
    commands.push(obj);
  }

  await registerCommands(clientId, commands, token);
  console.log(`mainbot: ${client.user.tag} (${client.user.id})`);
};
