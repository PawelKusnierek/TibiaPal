// Keep each player's accent consistent across transfers, damage and the supporting forms.
var loot_split_player_colors = new Map();
function loot_split_player_color(name) {
    var palette = ['#8fc7ff', '#e7b6ff', '#9dd5ba', '#ffd28c', '#ffb5c5', '#a8d7e8', '#d4c2ff', '#d6df9a', '#ffb98d', '#a8c4ff', '#9de3d5', '#f3c9e8'];
    if (!loot_split_player_colors.has(name)) {
        var index = loot_split_player_colors.size;
        loot_split_player_colors.set(name, palette[index] || 'hsl(' + ((index * 137.508) % 360).toFixed(2) + ', 70%, 78%)');
    }
    return loot_split_player_colors.get(name);
}

function loot_split_player_markup(name) {
    var escaped = String(name).replace(/[&<>"']/g, function (character) {
        return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character];
    });
    return '<strong class="tls-player-name" style="--tls-player-color: ' + loot_split_player_color(name) + '">' + escaped + '</strong>';
}

function initial_submit() {
    // Migrate old history format to new format before processing
    migrate_old_history_format();
    
    valid_data = validate_analyser_data(0);
    if (!valid_data) {
        return false;
    }

    is_regularlootsplit = document.getElementById("regularlootsplit").checked;
    is_extraexpenseslootsplit = document.getElementById("extraexpenseslootsplit")
        .checked;
    is_removeplayerslootsplit = document.getElementById("removeplayerslootsplit")
        .checked;

    if (is_regularlootsplit || is_extraexpenseslootsplit) {
        preplootsplit();
    } else if (is_removeplayerslootsplit) {
        prepare_remove_players_lootsplit();
    }
}

function migrate_old_history_format() {
    const history = JSON.parse(
        localStorage.getItem("tibialootsplitresults") || "[]"
    );
    
    if (history.length === 0) {
        return; // No history to migrate
    }
    
    // Check if we need to migrate (if history length is not divisible by 7)
    if (history.length % 7 !== 0) {
        const migratedHistory = [];
        const itemsPerOldRow = 6;
        const numberOfRows = Math.floor(history.length / itemsPerOldRow);
        
        for (let i = 0; i < numberOfRows; i++) {
            const startIndex = i * itemsPerOldRow;
            // Copy the 6 existing items
            for (let j = 0; j < itemsPerOldRow; j++) {
                migratedHistory.push(history[startIndex + j]);
            }
            // Add dummy log entry for old format
            migratedHistory.push("Log not available");
        }
        
        // Save the migrated history
        localStorage.setItem("tibialootsplitresults", JSON.stringify(migratedHistory));
    }
}

function preplootsplit() {
    //we remove the previous results
    extraExpensesDiv = document.getElementById("extra-expenses-div");
    resultsContent = document.getElementById("results");
    if (resultsContent.childNodes.length > 0) {
        var response = confirm("This will remove the previous result. Continue?");
        if (response == true) {
            resultsContent.innerHTML = "";
            extraExpensesDiv.innerHTML = "";
        } else {
            document.getElementById("tibialootsplitform").reset();
            return false;
        }
    }

    remove_tibialootsplit_html();

    //getting the raw analyser data and storing the original for history
    original_analyser_data = form.analyserData.value;
    analyser_data = form.analyserData.value.replace(/\s+/g, " ").trim().replace(" (Leader)", "");

    // Parsing the data from the log to find out profit per person and the balance of each player
    session_date = find_session_date(analyser_data);
    session_duration = find_session_duration(analyser_data);
    remove_first_section(analyser_data);
    number_of_players = find_total_number_of_players(analyser_data);
    players_and_their_balance = find_players_and_balance(
        analyser_data,
        number_of_players
    );
    total_profit = find_total_profit(players_and_their_balance);
    profit_per_person = total_profit / number_of_players;

    // Main logic part - works very well even if looks confusing, advise againt touching....
    who_to_pay_and_how_much = final_split(
        players_and_their_balance,
        profit_per_person,
        number_of_players
    );

    if (is_regularlootsplit) {
        regularlootsplit();
    } else if (is_extraexpenseslootsplit) {
        extra_expenses_click();
    }
}

function regularlootsplit() {
    // Final update back to the site
    update_the_html(
        who_to_pay_and_how_much,
        total_profit,
        profit_per_person,
        resultsContent,
        undefined
    );
    update_the_history_results();
    document.getElementById("tibialootsplitform").reset();
}

function prepare_remove_players_lootsplit() {
    // Store the original analyser data for history
    original_analyser_data = form.analyserData.value;
    analyser_data = form.analyserData.value.replace(/\s+/g, " ").trim().replace(" (Leader)", "");

    //remove all other content
    remove_tibialootsplit_html();

    session_date = find_session_date(analyser_data);
    session_duration = find_session_duration(analyser_data);
    remove_first_section(analyser_data);
    number_of_players = find_total_number_of_players(analyser_data);
    players_and_their_balance = find_players_and_balance(
        analyser_data,
        number_of_players
    );

    add_players_and_checkboxes(players_and_their_balance);
}

function calculate_remove_players_click() {
    list_of_players_to_remove = [];
    list_of_players_to_keep = [];
    for (var i = 0; i < players_and_their_balance.length; i++) {
        player = players_and_their_balance[i].name;
        checkbox_player = document.getElementById(player);
        checked = checkbox_player.checked;
        if (!checked) {
            list_of_players_to_remove.push(player);
        } else {
            list_of_players_to_keep.push(player);
        }
    }
    if (list_of_players_to_remove.length > 0) {
        player_names_list = list_of_players_to_keep;
        for (var j = 0; j < list_of_players_to_remove.length; j++) {
            for (var k = players_and_their_balance.length - 1; k >= 0; k--) {
                if (players_and_their_balance[k].name == list_of_players_to_remove[j]) {
                    players_and_their_balance.splice(k, 1);
                }
            }
        }
    }
    number_of_players = number_of_players - list_of_players_to_remove.length;

    total_profit = find_total_profit(players_and_their_balance);
    profit_per_person = total_profit / number_of_players;

    // Main logic part - works very well even if looks confusing, advise againt touching....
    who_to_pay_and_how_much = final_split(
        players_and_their_balance,
        profit_per_person,
        number_of_players
    );

    document.getElementById("list-remove-players").innerHTML = "";
    calculate_button = document.getElementById("submitremoveplayers");
    calculate_button.style.display = "none";
    set_loot_split_panel("tls-players-panel", false);

    // Final update back to the site

    update_the_html(
        who_to_pay_and_how_much,
        total_profit,
        profit_per_person,
        resultsContent,
        original_analyser_data
    );
    update_the_history_results();
    document.getElementById("extra-expenses-div").innerHTML = "";
}

function extra_expenses_click() {
    remove_tibialootsplit_html();
    set_loot_split_panel("tls-expenses-panel", true);
    document.getElementById("extra-container").style.display = "flex";
    document.getElementById("extra-expense-table").style.display = "table";

    for (i = 0; i < players_and_their_balance.length; i++) {
        player_name = players_and_their_balance[i].name;
        var tableRef = document
            .getElementById("extra-expense-table")
            .getElementsByTagName("tbody")[0];
        var newRow = tableRef.insertRow();

        var thirdCell = newRow.insertCell(0);
        var thirdCellTextBox = document.createElement("input");
        thirdCellTextBox.type = "number";
        thirdCellTextBox.min = "0";
        thirdCellTextBox.setAttribute("aria-label", player_name + " extra gold expense in k");
        thirdCellTextBox.name = "Text1";
        thirdCellTextBox.id = "goldExpense" + i;
        thirdCell.appendChild(thirdCellTextBox);
        var secondCell = newRow.insertCell(0);
        var secondCellTextBox = document.createElement("input");
        secondCellTextBox.type = "number";
        secondCellTextBox.min = "0";
        secondCellTextBox.setAttribute("aria-label", player_name + " extra Tibia Coin expense");
        secondCellTextBox.name = "Text1";
        secondCellTextBox.id = "TCexpense" + i;
        secondCell.appendChild(secondCellTextBox);
        var firstCell = newRow.insertCell(0);
        var firstCellText = document.createTextNode(player_name);
        firstCell.id = i;
        firstCell.className = "tls-player-name";
        firstCell.setAttribute("style", "--tls-player-color: " + loot_split_player_color(player_name));
        firstCell.appendChild(firstCellText);
    }
}

function calculate_extra_expenses_click() {
    tibia_coin_value = document.getElementById("TCvalue").value;
    var tableRef = document
        .getElementById("extra-expense-table")
        .getElementsByTagName("tbody")[0];
    for (i = 1; i < tableRef.children.length; i++) {
        player_name = tableRef.children[i].cells[0].innerHTML;
        player_extra_tc = tableRef.children[i].cells[1].firstChild.value;
        player_extra_gold = tableRef.children[i].cells[2].firstChild.value;
        player_extra_expense =
            player_extra_tc * tibia_coin_value + player_extra_gold * 1000;
        total_profit = total_profit - player_extra_expense;
        players_and_their_balance[i - 1].balance =
            parseInt(players_and_their_balance[i - 1].balance) - player_extra_expense;
    }

    // re-calculating the payout based on updated figured
    profit_per_person = total_profit / number_of_players;
    who_to_pay_and_how_much = final_split(
        players_and_their_balance,
        profit_per_person,
        number_of_players
    );

    // Final update back to the site

    // Remove the extra expenses form before updating HTML
    remove_old_html();

    update_the_html(
        who_to_pay_and_how_much,
        total_profit,
        profit_per_person,
        resultsContent,
        original_analyser_data
    );
    update_the_history_results();
}

// function to verify the integrity of the entered data
function validate_analyser_data(ref) {
    form = document.forms[ref];
    if (form.analyserData.value == "") {
        window.alert("Analyser data cannot be empty");
        document.getElementById("tibialootsplitform").reset();
        return false;
    }

    if (
        form.analyserData.value.length < 50 ||
        !form.analyserData.value.includes("Balance") ||
        !form.analyserData.value.includes("Supplies") ||
        !form.analyserData.value.includes("Loot") ||
        !form.analyserData.value.includes("Session data") ||
        !form.analyserData.value.includes("Loot Type")
    ) {
        window.alert(
            "Incorrect analyser data. Please copy the log and try again. \nIf you believe this is a mistake, please raise a bug report."
        );
        document.getElementById("tibialootsplitform").reset();
        return false;
    }

    return true;
}

function find_session_date(data) {
    return data.substring(19, 29);
}

function find_session_duration(data) {
    index = data.indexOf("Session: ");
    return data.substring(index + 9, index + 14);
}

function calculate_profit_per_hour(profit_per_person, session_duration) {
    // Convert session duration from "HH:MM" format to total minutes
    const timeParts = session_duration.split(':');
    const hours = parseInt(timeParts[0]);
    const minutes = parseInt(timeParts[1]);
    const totalMinutes = hours * 60 + minutes;
    
    // Calculate profit per hour: (profit_per_person / total_minutes) * 60
    const profitPerHour = (profit_per_person / totalMinutes) * 60;
    
    return profitPerHour;
}

function calculate_damage_breakdown(analyser_data, players_and_their_balance) {
    try {
        const damageBreakdown = [];
        let data = analyser_data;
        
        // For each player, find their damage value
        for (let i = 0; i < players_and_their_balance.length; i++) {
            const playerName = players_and_their_balance[i].name;
            
            // Find the player's name in the analyser data
            const playerNameIndex = data.indexOf(playerName);
            if (playerNameIndex === -1) {
                console.log("Couldn't find player name:", playerName);
                continue;
            }
            
            // Find the "Damage:" entry that follows this player name
            const damageIndex = data.indexOf("Damage:", playerNameIndex);
            if (damageIndex === -1) {
                console.log("Couldn't find Damage: for player:", playerName);
                continue;
            }
            
            // Find the "Healing:" entry that follows the Damage entry
            const healingIndex = data.indexOf("Healing:", damageIndex);
            if (healingIndex === -1) {
                console.log("Couldn't find Healing: for player:", playerName);
                continue;
            }
            
            // Extract damage value
            const damageValue = data.substring(damageIndex + 7, healingIndex).trim();
            const damageNumber = parseInt(damageValue.replace(/,/g, ""));
            
            if (isNaN(damageNumber)) {
                console.log("Invalid damage value for player:", playerName, "value:", damageValue);
                continue;
            }
            
            damageBreakdown.push({
                name: playerName,
                damage: damageNumber
            });
        }
        
        // Calculate total damage
        const totalDamage = damageBreakdown.reduce((sum, player) => sum + player.damage, 0);
        
        if (totalDamage === 0) {
            console.log("Total damage is 0, cannot calculate percentages");
            return null;
        }
        
        // Calculate percentages
        const damagePercentages = damageBreakdown.map(player => ({
            name: player.name,
            percentage: Math.round((player.damage / totalDamage) * 1000) / 10
        }));
        
        // Sort by damage percentage in descending order (highest first)
        damagePercentages.sort((a, b) => b.percentage - a.percentage);
        
        return damagePercentages;
    } catch (error) {
        console.log("Error calculating damage breakdown:", error);
        return null;
    }
}

function remove_first_section(data) {
    index = data.indexOf("Balance: ");
    substring1 = data.substring(index + 9);
    index2 = substring1.indexOf(" ");
    substring2 = substring1.substring(0, index2);
    analyser_data = substring1.substring(substring2.length + 1);
}

function find_total_profit(players_and_their_balance) {
    let total_balance = 0;
    for (i = 0; i < players_and_their_balance.length; i++) {
        total_balance =
            total_balance + parseInt(players_and_their_balance[i]["balance"]);
    }
    return total_balance;
}

function find_total_number_of_players(data) {
    return (count = (data.match(/Balance/g) || []).length);
}

function find_players_and_balance(data, number_of_players) {
    players_and_balance = [];
    player_names_list = [];
    for (let i = 0; i < number_of_players; i++) {
        index_loot = data.indexOf("Loot:");
        name_of_player = data.substring(0, index_loot);
        name_of_player = name_of_player.trim();
        index_balance = data.indexOf("Balance: ");
        index_damage = data.indexOf("Damage: ");
        balance_of_player = data.substring(index_balance + 9, index_damage);
        balance_of_player = balance_of_player.split(",").join("");
        balance_of_player = balance_of_player.trim();
        players_and_balance.push({
            name: name_of_player,
            balance: balance_of_player,
        });
        player_names_list.push(name_of_player);
        index_healing = data.indexOf("Healing: ");
        data = data.substring(index_healing + 9);
        index_space = data.indexOf(" ");
        data = data.substring(index_space + 1);
    }
    return players_and_balance;
}

function final_split(
    players_and_their_balance,
    profit_per_person,
    number_of_players
) {
    players_and_outstanding_payment = [];
    for (let i = 0; i < number_of_players; i++) {
        name = players_and_their_balance[i]["name"];
        oustanding_payment =
            profit_per_person - players_and_their_balance[i]["balance"];
        players_and_outstanding_payment.push({
            name: name,
            balance: oustanding_payment,
        });
    }
    who_to_pay_and_how_much = [];
    for (let i = 0; i < number_of_players; i++) {
        if (players_and_outstanding_payment[i]["balance"] < 0) {
            while (Math.abs(players_and_outstanding_payment[i]["balance"]) > 5) {
                for (let j = 0; j < number_of_players; j++) {
                    if (players_and_outstanding_payment[j]["balance"] > 0) {
                        if (
                            players_and_outstanding_payment[j]["balance"] >
                            Math.abs(players_and_outstanding_payment[i]["balance"])
                        ) {
                            players_and_outstanding_payment[j]["balance"] =
                                players_and_outstanding_payment[j]["balance"] +
                                players_and_outstanding_payment[i]["balance"];
                            who_to_pay_and_how_much.push({
                                name: players_and_outstanding_payment[i]["name"],
                                amount: Math.abs(players_and_outstanding_payment[i]["balance"]),
                                to_who: players_and_outstanding_payment[j]["name"],
                            });
                            players_and_outstanding_payment[i]["balance"] = 0;
                        } else {
                            players_and_outstanding_payment[i]["balance"] =
                                players_and_outstanding_payment[i]["balance"] +
                                players_and_outstanding_payment[j]["balance"];
                            players_and_outstanding_payment[j]["balance"] = Math.round(
                                players_and_outstanding_payment[j]["balance"]
                            );
                            who_to_pay_and_how_much.push({
                                name: players_and_outstanding_payment[i]["name"],
                                amount: Math.abs(players_and_outstanding_payment[j]["balance"]),
                                to_who: players_and_outstanding_payment[j]["name"],
                            });
                            players_and_outstanding_payment[j]["balance"] = 0;
                        }
                    }
                }
            }
        }
    }
    return who_to_pay_and_how_much;
}

function update_the_html(
    who_to_pay_and_how_much,
    total_profit,
    profit_per_person,
    resultsContent,
    analyser_data_from_history
) {
    transfer_array = [];
    copy_button_array = [];
    var discord_output = [];
    resultsContent = document.getElementById("results");
    resultsContent.innerHTML = "";
    set_loot_split_panel("tls-results-panel", true);

    for (let i = 0; i < who_to_pay_and_how_much.length; i++) {
        var amount = who_to_pay_and_how_much[i]["amount"];
        var gp_amount = Math.round(amount);
        var payer_name = who_to_pay_and_how_much[i]["name"];
        var payee_name = who_to_pay_and_how_much[i]["to_who"];
        var payer_html = loot_split_player_markup(payer_name);
        var payee_html = loot_split_player_markup(payee_name);
        
        var copy_payee_name = payee_name

        // Hacky way of handling character names containing ', otherwise breaks the copy to clipboard function call 
        if (payee_name.includes("'")) {
            console.log(payee_name)
            copy_payee_name = copy_payee_name.replace("'","*")
        }
        var copy_button = `<button type="button" onclick='copy_to_clipboard("transfer ${gp_amount} to ${copy_payee_name}", "${copy_payee_name}")'>Copy transfer</button>`;

        if (amount != 0) {
            if (amount > 1000000) {
                amount = (amount / 1000000).toFixed(2);
                transfer_message = `${payer_html} to pay <b> ${amount}kk </b> to ${payee_html} (Bank: <b> transfer ${gp_amount} to ${payee_html}</b>)`;
                transfer_array.push(transfer_message);
                copy_button_array.push(`${copy_button}`);
                discord_output.push(
                    payer_name +
                    " to pay " +
                    amount +
                    " kk to " +
                    payee_name +
                    " (Bank: transfer " +
                    gp_amount +
                    " to " +
                    payee_name
                );
            } else if (amount > 1000) {
                amount = Math.round(amount / 1000);
                transfer_message = `${payer_html} to pay <b> ${amount}k </b> to ${payee_html} (Bank: <b> transfer ${gp_amount} to ${payee_html}</b>)`;
                transfer_array.push(transfer_message);
                copy_button_array.push(`${copy_button}`);
                discord_output.push(
                    payer_name +
                    " to pay " +
                    amount +
                    " k to " +
                    payee_name +
                    " (Bank: transfer " +
                    gp_amount +
                    " to " +
                    payee_name
                );
            } else {
                transfer_message = `${payer_html} to pay <b> ${gp_amount} gp </b> to ${payee_html} (Bank: <b> transfer  ${gp_amount} to ${payee_html} </b>)`;
                transfer_array.push(transfer_message);
                copy_button_array.push(`${copy_button}`);
                discord_output.push(
                    payer_name +
                    " to pay " +
                    gp_amount +
                    " gp to " +
                    payee_name +
                    " (Bank: transfer " +
                    gp_amount +
                    " to " +
                    payee_name
                );
            }
        }
    }

    //if (transfer_array.length > 8) {
    //    document.getElementById("footer").style.display = "none"
    //}

    resultsContent.innerHTML = "<h3>Transfers</h3>";
    if (transfer_array.length === 0) resultsContent.innerHTML += "<p>No transfers needed. The loot is already balanced.</p>";

    for (let j = 0; j < transfer_array.length; j++) {
        resultsContent.innerHTML =
            resultsContent.innerHTML + '<div class="tls-transfer"><p>' + transfer_array[j] + "</p>" +
            '<div class="copy_button_div">' +
            copy_button_array[j] +
            "</div></div>";
    }

    let profit = false;
    if (total_profit > 0) {
        profit = true;
    }

    if (Math.abs(total_profit) > 1000000) {
        total_profit = (total_profit / 1000000).toFixed(2) + "kk~";
    } else if (Math.abs(total_profit) > 1000) {
        total_profit = Math.round(total_profit / 1000) + "k~";
    } else {
        total_profit = total_profit + " gp";
    }

    // Store raw profit per person before formatting
    const raw_profit_per_person = profit_per_person;
    
    if (Math.abs(profit_per_person) > 1000000) {
        profit_per_person = (profit_per_person / 1000000).toFixed(2) + "kk~";
    } else if (Math.abs(profit_per_person) > 1000) {
        profit_per_person = Math.round(profit_per_person / 1000) + "k~";
    } else {
        profit_per_person = Math.round(profit_per_person);
        profit_per_person = profit_per_person + " gp";
    }
    
    // Calculate profit per hour using raw values (only if session_duration is available)
    let profitPerHourFormatted = null;
    if (session_duration && session_duration !== "Log not available") {
        try {
            const profitPerHour = calculate_profit_per_hour(raw_profit_per_person, session_duration);
            
            if (Math.abs(profitPerHour) > 1000000) {
                profitPerHourFormatted = (profitPerHour / 1000000).toFixed(2) + "kk~";
            } else if (Math.abs(profitPerHour) > 1000) {
                profitPerHourFormatted = Math.round(profitPerHour / 1000) + "k~";
            } else {
                profitPerHourFormatted = Math.round(profitPerHour) + " gp";
            }
        } catch (error) {
            // If calculation fails, don't show profit per hour
            profitPerHourFormatted = null;
        }
    }
    
    // Calculate damage breakdown (only if analyser data is available)
    let damageBreakdownFormatted = null;
    let analyser_data_for_damage = null;
    
    // Use analyser data from history if provided, otherwise use form data
    if (analyser_data_from_history && analyser_data_from_history !== "Log not available") {
        analyser_data_for_damage = analyser_data_from_history.replace(" (Leader)", "");
    } else if (form && form.analyserData && form.analyserData.value && form.analyserData.value !== "Log not available") {
        analyser_data_for_damage = form.analyserData.value.replace(" (Leader)", "");
    }
    
    if (analyser_data_for_damage) {
        try {
            const damageBreakdown = calculate_damage_breakdown(analyser_data_for_damage, players_and_their_balance);
            
            if (damageBreakdown && damageBreakdown.length > 0) {
                damageBreakdownFormatted = damageBreakdown.map(player => 
                    `${loot_split_player_markup(player.name)} - <b>${player.percentage}%</b>`
                ).join(", ");
            }
        } catch (error) {
            // If calculation fails, don't show damage breakdown
            damageBreakdownFormatted = null;
        }
    }

    if (profit) {
        resultsContent.innerHTML =
            resultsContent.innerHTML +
            "<p> Total profit: " +
            '<span id="profit_positive">' +
            total_profit +
            "</span> which is: " +
            '<span id="profit_positive">' +
            profit_per_person +
            "</span> for each player. </p >";
        discord_output.push(
            "Total profit: " +
            total_profit +
            " which is: " +
            profit_per_person +
            " for each player."
        );
        resultsContent.innerHTML =
            resultsContent.innerHTML + '<div class="block_element"></div>';
        
        // Add profit per hour line (only if calculation was successful)
        if (profitPerHourFormatted !== null) {
            resultsContent.innerHTML =
                resultsContent.innerHTML +
                "<p> Session duration: " +
                session_duration +
                "h, which is: " +
                '<span id="profit_positive">' +
                profitPerHourFormatted +
                "</span> for each player per hour. </p >";
            discord_output.push(
                "Session duration: " +
                session_duration +
                "h, which is: " +
                profitPerHourFormatted +
                " for each player per hour."
            );
            resultsContent.innerHTML =
                resultsContent.innerHTML + '<div class="block_element"></div>';
        }
        
        // Add damage breakdown line (only if calculation was successful)
        if (damageBreakdownFormatted !== null) {
            resultsContent.innerHTML =
                resultsContent.innerHTML +
                "<p> Damage Split: " +
                damageBreakdownFormatted +
                ". </p >";
            discord_output.push(
                "Damage Split: " +
                damageBreakdownFormatted +
                "."
            );
            resultsContent.innerHTML =
                resultsContent.innerHTML + '<div class="block_element"></div>';
        }
    } else {
        resultsContent.innerHTML =
            resultsContent.innerHTML +
            "<p> Total waste: " +
            '<span id="profit_negative">' +
            total_profit +
            "</span> which is: " +
            '<span id="profit_negative">' +
            profit_per_person +
            "</span> for each player. </p >";
        discord_output.push(
            "Total waste: " +
            total_profit +
            " which is: " +
            profit_per_person +
            " for each player."
        );
        resultsContent.innerHTML =
            resultsContent.innerHTML + '<div class="block_element"></div>';
        
        // Add waste per hour line (only if calculation was successful)
        if (profitPerHourFormatted !== null) {
            resultsContent.innerHTML =
                resultsContent.innerHTML +
                "<p> Session duration: " +
                session_duration +
                "h, which is: " +
                '<span id="profit_negative">' +
                profitPerHourFormatted +
                "</span> for each player per hour. </p >";
            discord_output.push(
                "Session duration: " +
                session_duration +
                "h, which is: " +
                profitPerHourFormatted +
                " for each player per hour."
            );
            resultsContent.innerHTML =
                resultsContent.innerHTML + '<div class="block_element"></div>';
        }
        
        // Add damage breakdown line (only if calculation was successful)
        if (damageBreakdownFormatted !== null) {
            resultsContent.innerHTML =
                resultsContent.innerHTML +
                "<p> Damage Breakdown: " +
                damageBreakdownFormatted +
                ". </p >";
            discord_output.push(
                "Damage Breakdown: " +
                damageBreakdownFormatted +
                "."
            );
            resultsContent.innerHTML =
                resultsContent.innerHTML + '<div class="block_element"></div>';
        }
    }

    resultsContent.innerHTML =
        resultsContent.innerHTML +
        `<button type="button" id="copy-all-button" onclick='copy_whole_log()'>Copy summary for Discord</button>`;
    //resultsContent.style.border = "1px #0c0c0ce7 dotted"
    //resultsContent.style.borderRadius = "5px"
    //resultsContent.style.backgroundColor = "#272727e7"
}

function copy_to_clipboard(transferMsg, who_to_pay) {
    if (transferMsg.includes("*")) {
        transferMsg = transferMsg.replace("*","'")
        who_to_pay = who_to_pay.replace("*","'")
    }

    let attrid = who_to_pay.replace(/[^A-Z0-9]/gi, "_");
    let container = document.querySelector("#page-container");
    let input = document.createElement("input");

    input.type = "text";
    input.id = attrid;
    input.className = "hiddeninput";
    input.value = transferMsg;
    container.appendChild(input);

    let text_to_copy = document.querySelector(`#${attrid}`);

    text_to_copy.select();
    document.execCommand("copy");

    text_to_copy.remove();
}

function copy_whole_log() {
    let container = document.querySelector("#results");
    let discord_output_element = document.createElement("div");

    //discord_output_element.type = "textarea"
    discord_output_element.id = "discord_output_id";
    discord_output_element.className = "hiddeninput";
    discord_output_element.style.position = "fixed";
    discord_output_element.style.pointerEvents = "none";
    discord_output_element.style.opacity = 0;
    discord_output_element.innerHTML = "";

    paragraphs = document.getElementById("results").getElementsByTagName("p");
    number_of_paragraphs = paragraphs.length;

    var discord_output = "";

    for (i = 0; i < number_of_paragraphs; i++) {
        discord_output = discord_output + paragraphs[i].innerHTML + "<br /><br />";
    }

    var activeSheets = Array.prototype.slice
        .call(document.styleSheets)
        .filter(function (sheet) {
            return !sheet.disabled;
        });

    discord_output_element.innerHTML = discord_output;

    document.body.appendChild(discord_output_element);

    window.getSelection().removeAllRanges();

    var range = document.createRange();
    range.selectNode(discord_output_element);
    window.getSelection().addRange(range);

    document.execCommand("copy");

    for (var i = 0; i < activeSheets.length; i++) activeSheets[i].disabled = true;

    document.execCommand("copy");

    for (var i = 0; i < activeSheets.length; i++)
        activeSheets[i].disabled = false;
}

function set_loot_split_panel(id, visible) {
    var panel = document.getElementById(id);
    if (panel) panel.hidden = !visible;
}

function clear_loot_split_rows(id) {
    var table = document.getElementById(id);
    while (table.rows.length > 1) table.deleteRow(1);
}

function remove_tibialootsplit_html() {
    ["tls-results-panel", "tls-expenses-panel", "tls-players-panel", "tls-history-panel"].forEach(function (id) {
        set_loot_split_panel(id, false);
    });
    resultsContent = document.getElementById("results");
    resultsContent.innerHTML = "";
    document.getElementById("extra-expenses-div").innerHTML = "";
    document.getElementById("list-remove-players").innerHTML = "";
    document.getElementById("submitremoveplayers").style.display = "none";
    document.getElementById("extra-container").style.display = "none";
    document.getElementById("extra-expense-table").style.display = "none";
    clear_loot_split_rows("extra-expense-table");
    clear_loot_split_rows("tibialootsplit-history-table");
}

function reset_tibialootsplit() {
    remove_tibialootsplit_html();
    document.getElementById("tibialootsplitform").reset();
    document.getElementById("analyserData").focus();
}

function remove_old_html() {
    document.getElementById("extra-expenses-div").innerHTML = "";
    document.getElementById("extra-container").style.display = "none";
    document.getElementById("extra-expense-table").style.display = "none";
    set_loot_split_panel("tls-expenses-panel", false);
}

function add_players_and_checkboxes(players_and_their_balance) {
    list_remove_players_container = document.getElementById(
        "list-remove-players"
    );

    set_loot_split_panel("tls-players-panel", true);
    var p = document.createElement("p");
    p.textContent = "Uncheck players who won't share this split:";

    list_remove_players_container.appendChild(p);

    for (i = 0; i < players_and_their_balance.length; i++) {
        linebreak = document.createElement("br");
        list_remove_players_container.appendChild(linebreak);

        player = players_and_their_balance[i].name;
        var checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.name = "name";
        checkbox.value = "value";
        checkbox.id = player;

        var label = document.createElement("label");
        label.htmlFor = player;
        label.className = "tls-player-name";
        label.setAttribute("style", "--tls-player-color: " + loot_split_player_color(player));
        label.appendChild(document.createTextNode(player));

        list_remove_players_container.appendChild(checkbox);
        list_remove_players_container.appendChild(label);
        document.getElementById(player).checked = true;
    }

    calculate_button = document.getElementById("submitremoveplayers");
    calculate_button.style.display = "initial";
}

function view_tibialootsplit_history() {
    remove_tibialootsplit_html();
    set_loot_split_panel("tls-history-panel", true);
    document.getElementById("h4_history_tls").style.display = "block";
    document.getElementById("tibialootsplit-history-table").style.display = "table";

    const history = JSON.parse(
        localStorage.getItem("tibialootsplitresults") || "[]"
    );

    document.getElementById("tls-history-empty").hidden = history.length > 5;
    if (history.length > 5) {
        // Determine if we're dealing with old format (6 items) or new format (7 items)
        const isNewFormat = history.length % 7 === 0;
        const itemsPerRow = isNewFormat ? 7 : 6;
        number_of_loops = history.length / itemsPerRow;
        
        var tableRef = document
            .getElementById("tibialootsplit-history-table")
            .getElementsByTagName("tbody")[0];
        for (j = 0; j < number_of_loops; j++) {
            var newRow = tableRef.insertRow();
            for (i = 0; i < itemsPerRow; i++) {
                index = itemsPerRow * j + i;
                
                //covering 'first' result per row, i.e. the actual tibialootsplit results
                if (index == 0 || index % itemsPerRow == 0) {
                    let cell = newRow.insertCell(0);
                    cell.id = index;
                    cell.innerHTML =
                        "<button id='" +
                        index +
                        "' onclick='results_from_history(this.id)'>View split</button>";
                }
                //covering 'third' result per row, i.e. the names of players
                else if ((index + (itemsPerRow - 3)) % itemsPerRow == 0) {
                    let cell = newRow.insertCell(0);
                    cell.id = index;
                    players = history[index];
                    var players_array = players.split(",");
                    for (k = 0; k < players_array.length; k++) {
                        player = players_array[k];
                        player = player.trim();
                        cell.innerHTML = cell.innerHTML + loot_split_player_markup(player) + "<br/>";
                    }
                } else if ((index + (itemsPerRow - 2)) % itemsPerRow == 0) {
                    let cell = newRow.insertCell(0);
                    cell.id = index;
                    let formattedValue;
                    if (Math.abs(history[index]) > 1000000) {
                        formattedValue = (history[index] / 1000000).toFixed(2) + "kk~";
                    } else if (Math.abs(history[index]) > 1000) {
                        formattedValue = Math.round(history[index] / 1000) + "k~";
                    } else {
                        formattedValue = history[index] + " gp";
                    }
                    let cellTextBox = document.createTextNode(formattedValue);
                    cellTextBox.type = "text";
                    cellTextBox.name = "text" + index;
                    cellTextBox.id = index;
                    cell.appendChild(cellTextBox);
                } else if ((index + (itemsPerRow - 1)) % itemsPerRow == 0) {
                    let cell = newRow.insertCell(0);
                    cell.id = index;
                    let formattedValue;
                    if (Math.abs(history[index]) > 1000000) {
                        formattedValue = (history[index] / 1000000).toFixed(2) + "kk~";
                    } else if (Math.abs(history[index]) > 1000) {
                        formattedValue = Math.round(history[index] / 1000) + "k~";
                    } else {
                        formattedValue = Math.round(history[index]) + " gp";
                    }
                    let cellTextBox = document.createTextNode(formattedValue);
                    cellTextBox.type = "text";
                    cellTextBox.name = "text" + index;
                    cellTextBox.id = index;
                    cell.appendChild(cellTextBox);
                } else if (isNewFormat && i == 6) {
                    // Log column - only for new format (7th column, index 6)
                    // Insert at the end (no index parameter) so it appears in the last column
                    let cell = newRow.insertCell();
                    cell.id = index;
                    cell.innerHTML =
                        "<button id='log_" +
                        index +
                        "' onclick='copy_analyser_log(this.id)'>Copy log</button>";
                } else {
                    let cell = newRow.insertCell(0);
                    cell.id = index;
                    let cellTextBox = document.createTextNode(history[index]);
                    cellTextBox.type = "text";
                    cellTextBox.name = "text" + index;
                    cellTextBox.id = index;
                    cell.appendChild(cellTextBox);
                }
            }
        }
    }
}

function update_the_history_results() {
    const maxHistoryLength = 90;
    const history = JSON.parse(
        localStorage.getItem("tibialootsplitresults") || "[]"
    );
    const isHistoryMaxed = history.length === maxHistoryLength;

    players_formatted = "";
    for (i = 0; i < player_names_list.length; i++) {
        players_formatted = players_formatted + player_names_list[i] + ", ";
    }
    players_formatted = players_formatted.slice(0, -2);
    
    // Use the stored original_analyser_data variable instead of form.analyserData.value
    // This ensures we save the original analyser data even when the form gets modified
    const analyser_data_to_save = typeof original_analyser_data !== 'undefined' ? original_analyser_data : (form.analyserData.value || "Log not available");
    
    new_results = [
        who_to_pay_and_how_much,
        profit_per_person,
        total_profit,
        players_formatted,
        session_duration,
        session_date,
        analyser_data_to_save,
    ];
    const workingHistory = isHistoryMaxed
        ? history.slice(0, 90 - new_results.length)
        : history;

    const updatedHistory = new_results.concat(workingHistory);
    localStorage.setItem("tibialootsplitresults", JSON.stringify(updatedHistory));
}

function results_from_history(table_cell_id) {
    const history = JSON.parse(
        localStorage.getItem("tibialootsplitresults") || "[]"
    );

    who_to_pay_and_how_much = history[table_cell_id];
    total_profit = history[parseInt(table_cell_id) + 2];
    profit_per_person = history[parseInt(table_cell_id) + 1];
    session_duration = history[parseInt(table_cell_id) + 4]; // Add session duration
    
    // Get analyser data from history (7th item in each row)
    const analyser_data_from_history = history[parseInt(table_cell_id) + 6];

    resultsContent = document.getElementById("results");
    update_the_html(
        who_to_pay_and_how_much,
        total_profit,
        profit_per_person,
        resultsContent,
        analyser_data_from_history
    );

    set_loot_split_panel("tls-history-panel", false);
    document.getElementById("h4_history_tls").style.display = "none";
    document.getElementById("tibialootsplit-history-table").style.display =
        "none";
}

function copy_analyser_log(button_id) {
    const history = JSON.parse(
        localStorage.getItem("tibialootsplitresults") || "[]"
    );
    
    // Extract the index from the button ID (remove "log_" prefix)
    const index = parseInt(button_id.replace("log_", ""));
    
    // Check if this index exists in the history
    if (index >= history.length) {
        alert("No analyser log available for this entry.");
        return;
    }
    
    const analyser_log = history[index];
    
    // Check if analyser log exists and is not empty
    if (!analyser_log || analyser_log === "" || typeof analyser_log !== 'string' || analyser_log === "Log not available") {
        alert("No analyser log available for this entry.");
        return;
    }
    
    // Create a temporary input element to copy the text
    let container = document.querySelector("#page-container");
    let input = document.createElement("textarea");
    
    input.id = "temp_analyser_log";
    input.className = "hiddeninput";
    input.value = analyser_log;
    container.appendChild(input);
    
    let text_to_copy = document.querySelector("#temp_analyser_log");
    text_to_copy.select();
    document.execCommand("copy");
    
    text_to_copy.remove();
}
