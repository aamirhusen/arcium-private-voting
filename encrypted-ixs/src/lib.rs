use arcis::*;

#[encrypted]
mod circuits {
    use arcis::*;

    pub struct Vote {
        value: u8, // 1 = Yes, 0 = No
    }

    #[instruction]
    pub fn cast_vote(vote_ctxt: Enc<Shared, Vote>) -> Enc<Shared, u8> {
        let vote = vote_ctxt.to_arcis();
        vote_ctxt.owner.from_arcis(vote.value)
    }
}
